import { defineTool } from "@earendil-works/pi-durable";
import { obj, str, int, opt } from "@earendil-works/pi-schema";
import type { Bindings } from "../type";
import { mask } from "../messages/store";

const repo = "dreamhunter2333/cloudflare_temp_email";
const wiki = "https://temp-mail-docs.awsl.uk/zh/guide/";
const pages: Record<string, string> = {
    "common-issues": "FAQ 常见问题 报错 失败 troubleshooting",
    "quick-start": "入门 部署 开始 install deploy",
    "email-routing": "邮件路由 转发 收不到邮件 DNS MX Email Routing",
    "worker-vars": "环境变量 配置 密钥 Worker settings vars",
    "frontend-vars": "前端 配置 变量 Pages frontend",
    "config-send-mail": "发信 SMTP Resend 发送邮件",
    login: "凭据 管理员 登录 密码",
    "actions/github-action": "GitHub Actions CI 自动部署",
    "actions/d1": "GitHub Actions D1 数据库 迁移 升级",
    "actions/auto-update": "GitHub 自动更新",
    "feature/telegram": "Telegram 机器人",
    "feature/send-mail-api": "发信 API",
    "feature/mail-api": "邮件接口 API",
    "feature/accounts": "用户账号 注册",
    "feature/s3-attachment": "附件 R2 S3",
    "feature/webhook": "Webhook 推送",
    "cli/worker": "命令行 部署 Wrangler Worker",
    "cli/d1": "命令行 D1 数据库",
    "ui/worker": "控制台 部署 Worker",
    "ui/pages": "控制台 部署 Pages",
};

async function documentText(path: string) {
    if (!/^[\w-]+(?:\/[\w-]+)*$/.test(path)) throw new Error("Invalid Wiki page");
    const r = await fetch(
        `https://raw.githubusercontent.com/${repo}/main/vitepress-docs/docs/zh/guide/${path}.md`,
        { redirect: "manual", signal: AbortSignal.timeout(7000), cf: { cacheEverything: true, cacheTtl: 600 } },
    );
    if (!r.ok) throw new Error("Wiki unavailable");
    return r.text();
}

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

export function groupTools(env: Bindings, scope: string, enabled: boolean) {
    async function github<T>(path: string) {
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
            .bind(scope, ...args)
            .all();
        return output(res.results);
    };
    const fields = "mid,sent,sender,reply,substr(body,1,650) AS text";
    const messageId = obj({ mid: int({ minimum: 1 }) });
    return [
        defineTool({
            name: "search_messages",
            description: "Search this group's chat by text, sender alias and Unix seconds. Newest first.",
            parameters: obj({ query: opt(str()), sender: opt(str()), since: opt(int()), until: opt(int()) }),
            execute: async (a) =>
                rows(
                    `SELECT ${fields} FROM messages WHERE scope=? AND deleted_at IS NULL AND body IS NOT NULL
                AND instr(lower(body),lower(?)) AND (?='' OR sender=?) AND sent BETWEEN ? AND ? ORDER BY mid DESC LIMIT 12`,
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
                    `SELECT * FROM (SELECT ${fields} FROM messages WHERE scope=? AND deleted_at IS NULL AND body IS NOT NULL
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
                    `WITH RECURSIVE chain(mid,depth) AS (SELECT ?2,1 UNION ALL
                SELECT m.reply,depth+1 FROM messages m JOIN chain c ON m.mid=c.mid
                WHERE m.scope=?1 AND m.deleted_at IS NULL AND m.reply IS NOT NULL AND depth<12)
                SELECT ${fields} FROM messages WHERE scope=?1 AND deleted_at IS NULL AND body IS NOT NULL AND mid IN (SELECT mid FROM chain) ORDER BY mid`,
                    a.mid,
                ),
        }),
        defineTool({
            name: "search_wiki",
            description:
                "Find official Wiki guides by keywords. Returns matched excerpts and paths for read_wiki.",
            parameters: obj({ query: str() }),
            async execute({ query }) {
                const terms = query
                    .toLowerCase()
                    .split(/[\s,，]+/)
                    .filter(Boolean)
                    .slice(0, 10);
                const score = (key: string) =>
                    terms.filter((t) => (key + " " + pages[key]).toLowerCase().includes(t)).length;
                const paths = Object.keys(pages)
                    .sort((a, b) => score(b) - score(a))
                    .slice(0, 5);
                return output(
                    await Promise.all(
                        paths.map(async (path) => {
                            const text = await documentText(path).catch(() => "");
                            const matches = text
                                .split("\n")
                                .filter((s) => terms.some((t) => s.toLowerCase().includes(t)));
                            return {
                                path,
                                url: wiki + path,
                                title: pages[path],
                                excerpt: (matches.join("\n") || text).slice(0, 1000),
                            };
                        }),
                    ),
                );
            },
        }),
        defineTool({
            name: "read_wiki",
            description: "Read a Wiki path (without extension). Use offset to continue.",
            parameters: obj({ path: str(), offset: opt(int({ minimum: 0 })) }),
            async execute({ path, offset = 0 }) {
                const text = await documentText(path);
                return output({
                    url: wiki + path,
                    length: text.length,
                    content: text.slice(offset, offset + 7400),
                });
            },
        }),
        defineTool({
            name: "search_issues",
            description:
                "Search public project issues by generic keywords and optional open/closed state. Never send private chat content or identifiers.",
            parameters: obj({ query: str(), state: opt(str()) }),
            async execute({ query, state }) {
                const keywords = mask(query)
                    .replace(/[^\p{L}\p{N}._ -]/gu, " ")
                    .slice(0, 140);
                const q = `repo:${repo} is:issue ${state === "open" || state === "closed" ? "is:" + state : ""} ${keywords}`;
                const data = await github<{ items: Issue[] }>(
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
            parameters: obj({ number: int({ minimum: 1 }), page: opt(int({ minimum: 1 })) }),
            async execute({ number, page = 1 }) {
                const path = `repos/${repo}/issues/${number}`;
                const issue = await github<Issue>(path);
                if (issue.pull_request) return output("Not an issue");
                const comments = await github<Issue[]>(path + "/comments?per_page=8&page=" + page);
                return output({
                    ...excerpt(issue),
                    comments: comments.map((i) => ({ url: i.html_url, body: i.body?.slice(0, 580) })),
                });
            },
        }),
    ];
}
