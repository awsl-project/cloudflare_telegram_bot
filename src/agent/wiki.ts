import { syncTimes } from "../sync";
import { discordServerKey } from "../../shared/groups";
import type { Library, Settings } from "../../shared/admin";
import type { Bindings } from "../type";

type Entry = { path: string; sha: string; size: number; type: string };
type Page = { source: string; path: string; body: string };
const source = (c: Library) => [c.repo, c.branch, c.docs].join(":");
const encoded = (s: string) => s.split("/").map(encodeURIComponent).join("/");

export async function github<T>(env: Bindings, path: string) {
    const headers: Record<string, string> = {
        "User-Agent": "cloudflare-bot-console",
        Accept: "application/vnd.github+json",
    };
    if (env.config.github) headers.Authorization = "Bearer " + env.config.github;
    const r = await fetch("https://api.github.com/" + path, {
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error("GitHub unavailable " + r.status);
    return r.json<T>();
}

export async function publicRepo(env: Bindings, repo: string) {
    if (!repo) throw new Error("No repository configured");
    if (!env.config.github) return;
    const info = await github<{ private: boolean }>(env, "repos/" + repo);
    if (info.private !== false) throw new Error("Expected public repository");
}

export function librariesFor(config: Settings, scope: string) {
    const discord = scope.startsWith("discord:");
    const key = discord ? discordServerKey(scope) : "telegram:" + scope.split(":")[1];
    return config.libraries.filter(({ groups }) =>
        groups === "all" || groups.includes(key) || (discord && groups.includes(scope)),
    );
}

export async function syncWiki(env: Bindings, config: Settings, force = true) {
    const db = env.DB;
    const stats = { total: 0, remaining: 0, failed: 0 };
    const clock = await syncTimes(db, "wiki");
    const sources = new Map(config.libraries.filter((lib) => lib.wiki).map((lib) => [source(lib), lib]));
    const pending = [...sources.keys()].filter((key) => force || clock.due(key));
    const removed = Object.keys(clock.times).filter((key) => !sources.has(key));
    if (!pending.length && !removed.length) return stats;
    await db
        .prepare(
            `CREATE TABLE IF NOT EXISTS wiki_docs (
        source TEXT, path TEXT, sha TEXT, body TEXT, PRIMARY KEY(source,path))`,
        )
        .run();
    if (removed.length) {
        await db.batch([
            db
                .prepare("DELETE FROM wiki_docs WHERE source IN (SELECT value FROM json_each(?))")
                .bind(JSON.stringify(removed)),
            clock.save(Object.fromEntries(removed.map((key) => [key, null]))),
        ]);
    }
    const budget = Math.max(1, Math.floor(16 / pending.length));
    for (const key of pending) {
        const result = await syncSource(env, sources.get(key)!, budget).catch(() => null);
        if (!result) {
            stats.failed++;
            continue;
        }
        await clock.save({ [key]: result.remaining ? 0 : Date.now() }).run();
        stats.total += result.total;
        stats.remaining += result.remaining;
    }
    if (stats.failed) console.warn("Wiki source unavailable");
    return stats;
}

async function syncSource(env: Bindings, lib: Library, budget: number) {
    const { repo, branch, docs } = lib;
    const db = env.DB;
    const key = source(lib);
    await publicRepo(env, repo);
    const tree = await github<{ sha: string; tree: Entry[]; truncated: boolean }>(
        env,
        `repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    );
    if (tree.truncated) throw new Error("Incomplete GitHub tree");
    const prefix = docs && docs + "/";
    const pages = tree.tree
        .filter((e) => e.type === "blob" && e.path.startsWith(prefix) && e.path.endsWith(".md") && e.size <= 512000)
        .map((e) => ({ ...e, path: e.path.slice(prefix.length, -3) }));
    const { results } = await db.prepare("SELECT path,sha FROM wiki_docs WHERE source=?").bind(key).all<Entry>();
    const previous = new Map(results.map((e) => [e.path, e.sha]));
    const changed = pages.filter((e) => previous.get(e.path) !== e.sha);
    const writes: D1PreparedStatement[] = [];
    if (results.length)
        writes.push(
            db
                .prepare("DELETE FROM wiki_docs WHERE source=? AND path NOT IN (SELECT value FROM json_each(?))")
                .bind(key, JSON.stringify(pages.map((e) => e.path))),
        );
    for (let i = 0; i < Math.min(budget, changed.length); i += 4) {
        const loaded = await Promise.all(
            changed.slice(i, Math.min(budget, i + 4)).map(async (e) => {
                const r = await fetch(
                    `https://raw.githubusercontent.com/${repo}/${tree.sha}/${encoded(prefix + e.path)}.md`,
                    { redirect: "manual", signal: AbortSignal.timeout(8000) },
                );
                if (!r.ok) throw new Error("Wiki unavailable");
                return db
                    .prepare("INSERT OR REPLACE INTO wiki_docs(source,path,sha,body) VALUES(?,?,?,?)")
                    .bind(key, e.path, e.sha, await r.text());
            }),
        );
        writes.push(...loaded);
    }
    if (writes.length) await db.batch(writes);
    return { total: pages.length, remaining: Math.max(0, changed.length - budget) };
}

export async function readWiki(db: D1Database, libraries: Library[], path: string, name?: string) {
    const docs = libraries.filter((lib) => lib.wiki);
    const lib = name ? docs.find((item) => item.name === name) : docs.length === 1 ? docs[0] : undefined;
    if (!lib) throw new Error("Choose a library returned by search_wiki");
    const text = await db
        .prepare("SELECT body FROM wiki_docs WHERE source=? AND path=?")
        .bind(source(lib), path)
        .first<string>("body");
    if (!text) throw new Error("Wiki page unavailable");
    return { text, url: lib.wiki + encoded(path) };
}

export async function searchWiki(db: D1Database, libraries: Library[], query: string, question = query) {
    const sources = new Map(libraries.filter((lib) => lib.wiki).map((lib) => [source(lib), lib]));
    if (!sources.size) return [];
    const terms = [
        ...new Set(
            query
                .toLowerCase()
                .split(/[\s,，]+/)
                .filter(Boolean),
        ),
    ].slice(0, 10);
    if (!terms.length) return [];
    const rows = await db
        .prepare(
            `SELECT source,path,body,
        (SELECT sum(4*(instr(lower(wiki_docs.path),value)>0)+2*(instr(lower(substr(body,1,160)),value)>0)+
        (instr(lower(body),value)>0)) FROM json_each(?)) AS score
        FROM wiki_docs WHERE source IN (SELECT value FROM json_each(?)) AND score>0 ORDER BY score DESC,
        (substr(body,1,500) GLOB '*[一-鿿]*') = ? DESC, path LIMIT 5`,
        )
        .bind(JSON.stringify(terms), JSON.stringify([...sources.keys()]), Number(/[一-鿿]/u.test(question)))
        .all<Page>();
    return rows.results.map(({ source, path, body }) => {
        const lib = sources.get(source)!;
        const matches = body.split("\n").filter((line) => terms.some((t) => line.toLowerCase().includes(t)));
        return {
            path,
            library: lib.name,
            repo: lib.repo,
            url: lib.wiki + encoded(path),
            title: body.match(/^#\s+(.+)/m)?.[1].slice(0, 160) ?? path,
            excerpt: (matches.join("\n") || body).slice(0, 500),
        };
    });
}
