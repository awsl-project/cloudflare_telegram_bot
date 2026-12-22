import type { Settings } from "../shared/admin";
import { initVerification } from "./verification";

const defaults: Settings = { days: 30, count: 100000, cooldown: 60 };

export async function setup(db: D1Database) {
    await initVerification(db);
    const sql = [
        "CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, value TEXT NOT NULL)",
        `CREATE TABLE IF NOT EXISTS messages (
            scope TEXT, mid INTEGER, rev INTEGER, title TEXT, sender TEXT, body TEXT,
            sent INTEGER, reply INTEGER, topic INTEGER, deleted_at INTEGER, PRIMARY KEY(scope,mid))`,
        "CREATE INDEX IF NOT EXISTS messages_sent ON messages(sent)",
        "CREATE INDEX IF NOT EXISTS messages_group ON messages(scope,sent)",
        `CREATE TABLE IF NOT EXISTS reviews (
            id TEXT PRIMARY KEY, scope TEXT NOT NULL, mid INTEGER, rev INTEGER, title TEXT,
            sender TEXT, user_id INTEGER, body TEXT, reason TEXT, risk TEXT, confidence REAL, rescored_kind TEXT, status TEXT DEFAULT 'pending',
            created INTEGER, modified INTEGER DEFAULT (unixepoch()), UNIQUE(scope,mid,rev))`,
        "CREATE INDEX IF NOT EXISTS reviews_status ON reviews(status,created)",
        `CREATE TRIGGER IF NOT EXISTS outdated AFTER UPDATE OF rev ON messages WHEN NEW.rev > OLD.rev
            BEGIN UPDATE reviews SET status='edited', modified=unixepoch()
            WHERE scope=NEW.scope AND mid=NEW.mid AND rev<NEW.rev AND status='pending'; END`,
        `CREATE TABLE IF NOT EXISTS subscriptions (id TEXT PRIMARY KEY, device TEXT, data TEXT, created INTEGER DEFAULT (unixepoch()))`,
    ];
    await db.batch(sql.map((s) => db.prepare(s)));
    const migrations = [
        ["reviews", "user_id", "INTEGER"],
        ["reviews", "confidence", "REAL"],
        ["reviews", "rescored_kind", "TEXT"],
        ["messages", "deleted_at", "INTEGER"],
    ];
    for (const [table, column, type] of migrations) {
        const exists = await db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name=?`).bind(column).first();
        if (!exists) await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`).run();
    }
}

export async function settings(db: D1Database): Promise<typeof defaults> {
    const s = await db.prepare("SELECT value FROM settings WHERE id=1").first<string>("value");
    return s ? JSON.parse(s) : defaults;
}

export async function cleanup(db: D1Database) {
    if (!(await db.prepare("SELECT 1 FROM sqlite_master WHERE name='settings'").first())) return;
    const { days, count } = await settings(db);
    const tasks = [
        db.prepare("UPDATE reviews SET status='expired' WHERE status='pending' AND created<=unixepoch()-86400"),
        db.prepare(
            "UPDATE reviews SET body=NULL,reason=NULL,user_id=NULL WHERE body IS NOT NULL AND created<=unixepoch()-86400",
        ),
        db.prepare("DELETE FROM reviews WHERE created<=unixepoch()-90*86400"),
        db.prepare("DELETE FROM messages WHERE body IS NULL AND sent<=unixepoch()-86400"),
    ];
    if (days) tasks.push(db.prepare("DELETE FROM messages WHERE sent<=unixepoch()-?*86400").bind(days));
    if (count) {
        const groups = await db
            .prepare("SELECT scope FROM messages GROUP BY scope HAVING COUNT(*) > ?")
            .bind(count)
            .all<{ scope: string }>();
        for (const { scope } of groups.results)
            tasks.push(
                db
                    .prepare(
                        "DELETE FROM messages WHERE scope=?1 AND mid <= (SELECT mid FROM messages WHERE scope=?1 ORDER BY mid DESC LIMIT 1 OFFSET ?2)",
                    )
                    .bind(scope, count),
            );
    }
    await db.batch(tasks);
}
