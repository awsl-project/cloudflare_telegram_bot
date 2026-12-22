import type { Settings } from "../../shared/admin";
import type { Bindings } from "../type";

type Entry = { path: string; sha: string; size: number; type: string };
type Page = { path: string; body: string };
const source = (c: Settings) => [c.repo, c.branch, c.docs].join(":");
const encoded = (s: string) => s.split("/").map(encodeURIComponent).join("/");

export async function github<T>(env: Bindings, path: string) {
    const headers: Record<string, string> = {
        "User-Agent": "cloudflare-telegram-bot",
        Accept: "application/vnd.github+json",
    };
    if (env.GITHUB_TOKEN) headers.Authorization = "Bearer " + env.GITHUB_TOKEN;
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
    if (!env.GITHUB_TOKEN) return;
    const info = await github<{ private: boolean }>(env, "repos/" + repo);
    if (info.private !== false) throw new Error("Expected public repository");
}

export async function syncWiki(env: Bindings, config: Settings) {
    const { repo, branch, docs } = config;
    const db = env.DB;
    await db
        .prepare(
            `CREATE TABLE IF NOT EXISTS wiki_docs (
        source TEXT, path TEXT, sha TEXT, body TEXT, PRIMARY KEY(source,path))`,
        )
        .run();
    const key = source(config);
    if (!config.wiki) return { total: 0, remaining: 0 };
    await publicRepo(env, repo);
    const tree = await github<{ sha: string; tree: Entry[]; truncated: boolean }>(
        env,
        `repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    );
    if (tree.truncated) throw new Error("Incomplete GitHub tree");
    const prefix = docs && docs + "/";
    const pages = tree.tree
        .filter(
            (e) =>
                e.type === "blob" && e.path.startsWith(prefix) && e.path.endsWith(".md") && e.size <= 512000,
        )
        .map((e) => ({ ...e, path: e.path.slice(prefix.length, -3) }));
    const { results } = await db
        .prepare("SELECT path,sha FROM wiki_docs WHERE source=?")
        .bind(key)
        .all<Entry>();
    const previous = new Map(results.map((e) => [e.path, e.sha]));
    const changed = pages.filter((e) => previous.get(e.path) !== e.sha);
    const writes = [db.prepare("DELETE FROM wiki_docs WHERE source!=?").bind(key)];
    if (results.length)
        writes.push(
            db
                .prepare(
                    "DELETE FROM wiki_docs WHERE source=? AND path NOT IN (SELECT value FROM json_each(?))",
                )
                .bind(key, JSON.stringify(pages.map((e) => e.path))),
        );
    for (let i = 0; i < Math.min(16, changed.length); i += 4) {
        const loaded = await Promise.all(
            changed.slice(i, i + 4).map(async (e) => {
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
    await db.batch(writes);
    return { total: pages.length, remaining: Math.max(0, changed.length - 16) };
}

export async function readWiki(db: D1Database, config: Settings, path: string) {
    const text = await db
        .prepare("SELECT body FROM wiki_docs WHERE source=? AND path=?")
        .bind(source(config), path)
        .first<string>("body");
    if (!text) throw new Error("Wiki page unavailable");
    return text;
}

export async function searchWiki(db: D1Database, config: Settings, query: string) {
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
            `SELECT path,body FROM wiki_docs WHERE source=? ORDER BY
        (SELECT sum(4*(instr(lower(wiki_docs.path),value)>0)+2*(instr(lower(substr(body,1,160)),value)>0)+
        (instr(lower(body),value)>0)) FROM json_each(?)) DESC, path LIMIT 5`,
        )
        .bind(source(config), JSON.stringify(terms))
        .all<Page>();
    return rows.results.map(({ path, body }) => {
        const matches = body.split("\n").filter((line) => terms.some((t) => line.toLowerCase().includes(t)));
        return {
            path,
            url: config.wiki + encoded(path),
            title: body.match(/^#\s+(.+)/m)?.[1] ?? path,
            excerpt: (matches.join("\n") || body).slice(0, 1000),
        };
    });
}
