import { ensureMembers } from "./messages/actor";
import { discordSchema } from "./migrations/discord";
import { botSchema } from "./profiles";
import type { Settings } from "../shared/admin";
import { auditSchema } from "./audit";
import type { Bindings } from "./type";
import { topicKey } from "./messages/store";
import { settings } from "./settings";
import { initVerification } from "./verification";

const migrations = [
    ["reviews", "user_id", "INTEGER"],
    ["reviews", "confidence", "REAL"],
    ["reviews", "rescored_kind", "TEXT"],
    ["messages", "deleted_at", "INTEGER"],
];

export async function databaseStatus(db: D1Database) {
    const tables = ["settings", "messages", "reviews", "subscriptions", "verifications", "audit_events", "discord_commands"];
    const columns = [...migrations, ["reviews", "actor"]];
    const checks = columns.map(([table, column]) =>
        `EXISTS (SELECT 1 FROM pragma_table_info('${table}') WHERE name='${column}')`
    );
    return db.prepare(`SELECT CASE
        WHEN count(*)=0 THEN 'empty'
        WHEN count(*)=${tables.length} AND ${checks.join(" AND ")} THEN 'ready'
        ELSE 'migration' END AS status
        FROM sqlite_master WHERE type='table' AND name IN (${tables.map(() => "?").join(",")})`)
        .bind(...tables)
        .first<string>("status");
}

export async function ensureActorColumn(db: D1Database) {
    const exists = () => db.prepare("SELECT 1 FROM pragma_table_info('reviews') WHERE name='actor'").first();
    if (await exists()) return;
    try {
        await db.prepare("ALTER TABLE reviews ADD COLUMN actor TEXT").run();
    } catch (error) {
        if (!(await exists())) throw error;
    }
}

export async function setup(db: D1Database) {
    await initVerification(db);
    await ensureMembers(db);
    const sql = [
        botSchema,
        discordSchema,
        "CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, value TEXT NOT NULL)",
        `CREATE TABLE IF NOT EXISTS messages (
            scope TEXT, mid INTEGER, rev INTEGER, title TEXT, sender TEXT, body TEXT,
            sent INTEGER, reply INTEGER, topic INTEGER, deleted_at INTEGER, PRIMARY KEY(scope,mid))`,
        ...auditSchema,
        "CREATE INDEX IF NOT EXISTS messages_sent ON messages(sent)",
        "CREATE INDEX IF NOT EXISTS messages_topic ON messages(scope,topic,mid)",
        "CREATE INDEX IF NOT EXISTS messages_group ON messages(scope,sent)",
        `CREATE TABLE IF NOT EXISTS reviews (
            id TEXT PRIMARY KEY, scope TEXT NOT NULL, mid INTEGER, rev INTEGER, title TEXT,
            sender TEXT, user_id INTEGER, actor TEXT, body TEXT, reason TEXT, risk TEXT, confidence REAL, rescored_kind TEXT, status TEXT DEFAULT 'pending',
            created INTEGER, modified INTEGER DEFAULT (unixepoch()), UNIQUE(scope,mid,rev))`,
        "CREATE INDEX IF NOT EXISTS reviews_status ON reviews(status,created)",
        `CREATE TRIGGER IF NOT EXISTS outdated AFTER UPDATE OF rev ON messages WHEN NEW.rev > OLD.rev
            BEGIN UPDATE reviews SET status='edited', modified=unixepoch()
            WHERE scope=NEW.scope AND mid=NEW.mid AND rev<NEW.rev AND status='pending'; END`,
        `CREATE TABLE IF NOT EXISTS subscriptions (id TEXT PRIMARY KEY, device TEXT, data TEXT, created INTEGER DEFAULT (unixepoch()))`,
    ];
    await db.batch(sql.map((s) => db.prepare(s)));
    await ensureActorColumn(db);
    for (const [table, column, type] of migrations) {
        const exists = await db
            .prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name=?`)
            .bind(column)
            .first();
        if (!exists) await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`).run();
    }
}

export async function cleanup(env: Bindings, config?: Settings) {
    const db = env.DB;
    await ensureActorColumn(db);
    const { days, count } = config ?? await settings(db);
    await ensureMembers(db);
    const tasks = [
        db.prepare(`DELETE FROM member_profiles WHERE updated>0 AND updated<=unixepoch()-?*86400
            AND NOT EXISTS (SELECT 1 FROM verifications v WHERE v.bot_id||':'||v.chat_id=member_profiles.scope
                AND cast(v.user_id AS TEXT)=member_profiles.id)`).bind(Math.min(30, days || 30)),
        db.prepare(
            "UPDATE reviews SET status='expired' WHERE status='pending' AND created<=unixepoch()-86400",
        ),
        db.prepare(
            "UPDATE reviews SET body=NULL,reason=NULL,user_id=NULL,actor=NULL WHERE (body IS NOT NULL OR actor IS NOT NULL OR user_id IS NOT NULL) AND created<=unixepoch()-86400",
        ),
        db.prepare("DELETE FROM reviews WHERE created<=unixepoch()-90*86400"),
        db.prepare("DELETE FROM messages WHERE body IS NULL AND sent<=unixepoch()-86400"),
    ];
    async function prune(where: string, ...args: (string | number)[]) {
        const affected = await db
            .prepare(
                `SELECT scope,topic,max(mid) AS mid FROM messages WHERE ${where} AND body IS NOT NULL GROUP BY scope,topic`,
            )
            .bind(...args)
            .all<{ scope: string; topic: number | null; mid: number | string }>();
        for (const { scope, topic, mid } of affected.results)
            await env.AGENT.getByName(topicKey(scope, topic)).evictThrough(mid);
        tasks.push(db.prepare("DELETE FROM messages WHERE " + where).bind(...args));
    }
    if (days) await prune("sent<=?", Math.floor(Date.now() / 1000) - days * 86400);
    if (count) {
        const groups = await db
            .prepare("SELECT scope FROM messages GROUP BY scope HAVING COUNT(*) > ?")
            .bind(count)
            .all<{ scope: string }>();
        for (const { scope } of groups.results) {
            const mid = await db
                .prepare("SELECT mid FROM messages WHERE scope=? ORDER BY mid DESC LIMIT 1 OFFSET ?")
                .bind(scope, count)
                .first<number | string>("mid");
            if (mid != null) await prune("scope=? AND mid<=?", scope, mid);
        }
    }
    if (await db.prepare("SELECT 1 FROM sqlite_master WHERE name='audit_events'").first()) {
        tasks.push(
            db.prepare("DELETE FROM audit_events WHERE recorded<=unixepoch()-?*86400")
                .bind(Math.min(30, days || 30)),
        );
    }
    await db.batch(tasks);
}
