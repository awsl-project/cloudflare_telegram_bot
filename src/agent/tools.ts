import { defineTool } from "@earendil-works/pi-durable";
import { obj, str, int, opt } from "@earendil-works/pi-schema";
import type { Bindings } from "../type";
import type { Settings } from "../../shared/admin";
import { github, librariesFor, publicRepo, readWiki, searchWiki } from "./wiki";
import { displayNameSql } from "../messages/actor";
import { mask, type Incoming } from "../messages/store";

type Issue = {
    number: number;
    title: string;
    html_url: string;
    body: string;
    state: string;
    pull_request?: unknown;
};
const excerpt = (i: Issue) => ({
    number: i.number,
    title: i.title,
    url: i.html_url,
    state: i.state,
    body: i.body?.slice(0, 2200),
});

export function groupTools(
    env: Bindings,
    { scope, topic, body, sender }: Incoming,
    enabled: boolean,
    config: Settings,
    storage?: DurableObjectStorage,
) {
    const libraries = librariesFor(config, scope);
    const repos = [...new Set(libraries.map(lib => lib.repo))];
    function repository(requested?: string) {
        const repo = requested || (repos.length === 1 ? repos[0] : undefined);
        if (!repo || !repos.includes(repo)) throw new Error("Choose an available repository");
        return repo;
    }
    const output = (value: unknown) => ({
        output: [
            {
                type: "text" as const,
                text: JSON.stringify(value, (_key, v) => (typeof v === "string" ? mask(v) : v)),
            },
        ],
    });
    const rows = async (sql: string, ...args: (number | string)[]) => {
        if (!enabled) return output("Chat history disabled");
        const res = await env.DB.prepare(sql)
            .bind(scope, topic, ...args)
            .all<{ mid: number; senderId: string }>();
        if (storage && res.results.length) {
            const earliest = Math.min(...res.results.map((r) => r.mid));
            await storage.transaction(async (tx) => {
                if (earliest < ((await tx.get<number>("first")) ?? Infinity)) await tx.put("first", earliest);
            });
        }
        return output(res.results.map(({senderId,...row})=>({...row, sameSpeaker:senderId===sender})));
    };
    const fields = `mid,sent,sender AS senderId,${displayNameSql} AS sender,reply,substr(body,1,650) AS text`;
    const messageId = obj({ mid: int({ minimum: 1 }) });
    return [
        defineTool({
            name: "search_messages",
            description:
                "Search only this topic by text, display name and Unix seconds. Check sameSpeaker because names can repeat. Newest first.",
            parameters: obj({ query: opt(str()), sender: opt(str()), since: opt(int()), until: opt(int()) }),
            execute: async (a) =>
                rows(
                    `SELECT ${fields} FROM messages WHERE scope=? AND topic IS ? AND deleted_at IS NULL AND body IS NOT NULL AND sender!='Bot'
                AND instr(lower(body),lower(?)) AND (?='' OR ${displayNameSql}=?) AND sent BETWEEN ? AND ? ORDER BY mid DESC LIMIT 12`,
                    a.query ?? "",
                    a.sender ?? "",
                    a.sender ?? "",
                    a.since ?? 0,
                    a.until ?? Math.floor(Date.now() / 1000),
                ),
        }),
        defineTool({
            name: "get_message_context",
            description: "Read nearby group messages around a message ID.",
            parameters: messageId,
            execute: async (a) =>
                rows(
                    `SELECT * FROM (SELECT ${fields} FROM messages WHERE scope=? AND topic IS ? AND deleted_at IS NULL AND body IS NOT NULL AND sender!='Bot'
                ORDER BY abs(mid-?) LIMIT 11) ORDER BY mid`,
                    a.mid,
                ),
        }),
        defineTool({
            name: "get_reply_chain",
            description: "Follow replies to earlier group messages.",
            parameters: messageId,
            execute: async (a) =>
                rows(
                    `WITH RECURSIVE chain(mid,depth) AS (SELECT ?3,1 UNION ALL
                SELECT m.reply,depth+1 FROM messages m JOIN chain c ON m.mid=c.mid
                WHERE m.scope=?1 AND m.topic IS ?2 AND m.deleted_at IS NULL AND m.reply IS NOT NULL AND depth<12)
                SELECT ${fields} FROM messages WHERE scope=?1 AND topic IS ?2 AND deleted_at IS NULL AND body IS NOT NULL AND sender!='Bot' AND mid IN (SELECT mid FROM chain) ORDER BY mid`,
                    a.mid,
                ),
        }),
        defineTool({
            name: "search_wiki",
            description:
                "Find official Wiki guides by keywords. Returns matched excerpts and paths for read_wiki.",
            parameters: obj({ query: str() }),
            async execute({ query }) {
                return output(await searchWiki(env.DB, libraries, query, body));
            },
        }),
        defineTool({
            name: "read_wiki",
            description: "Use the exact library and path returned by search_wiki. Use offset to continue.",
            parameters: obj({ library: opt(str()), path: str(), offset: opt(int({ minimum: 0 })) }),
            async execute({ library, path, offset = 0 }) {
                const { text, url } = await readWiki(env.DB, libraries, path, library);
                return output({
                    url,
                    length: text.length,
                    content: text.slice(offset, offset + 7400),
                });
            },
        }),
        defineTool({
            name: "search_issues",
            description:
                "Search public project issues by generic keywords and optional open/closed state. Never send private chat content or identifiers.",
            parameters: obj({ repo: opt(str()), query: str(), state: opt(str()) }),
            async execute({ query, state, repo: requested }) {
                const repo = repository(requested);
                await publicRepo(env, repo);
                const keywords = mask(query)
                    .replace(/[^\p{L}\p{N}._ -]/gu, " ")
                    .slice(0, 140);
                const q = `repo:${repo} is:issue ${state === "open" || state === "closed" ? "is:" + state : ""} ${keywords}`;
                const data = await github<{ items: Issue[] }>(
                    env,
                    "search/issues?per_page=5&q=" + encodeURIComponent(q),
                );
                return output(
                    data.items
                        .filter((i) => i.html_url.startsWith("https://github.com/" + repo + "/issues/"))
                        .map((i) => ({ ...excerpt(i), body: i.body?.slice(0, 460) })),
                );
            },
        }),
        defineTool({
            name: "read_issue",
            description: "Read a project issue and a page of comments.",
            parameters: obj({ repo: opt(str()), number: int({ minimum: 1 }), page: opt(int({ minimum: 1 })) }),
            async execute({ number, page = 1, repo: requested }) {
                const repo = repository(requested);
                await publicRepo(env, repo);
                const path = `repos/${repo}/issues/${number}`;
                const issue = await github<Issue>(env, path);
                if (issue.pull_request) return output("Not an issue");
                const comments = await github<Issue[]>(env, path + "/comments?per_page=8&page=" + page);
                return output({
                    ...excerpt(issue),
                    comments: comments.map((i) => ({ url: i.html_url, body: i.body?.slice(0, 580) })),
                });
            },
        }),
    ].filter((tool) => {
        if (tool.name.endsWith("_wiki")) return libraries.some(lib => lib.wiki);
        if (tool.name.includes("issue")) return repos.length > 0;
        return enabled;
    });
}
