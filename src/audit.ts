type Target = { scope: string; sender: string; mid?: number | string; rev?: number };
type Event = "membership" | "verification" | "member_check" | "ban" | "delete" | "retry" | "review" | "message" | "ai";

export const auditSchema = [
    `CREATE TABLE IF NOT EXISTS audit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, sender TEXT NOT NULL,
        mid INTEGER, rev INTEGER, event TEXT NOT NULL, detail TEXT NOT NULL,
        occurred INTEGER NOT NULL, recorded INTEGER NOT NULL DEFAULT (unixepoch()))`,
    "CREATE UNIQUE INDEX IF NOT EXISTS audit_member_update ON audit_events(scope,rev,occurred) WHERE event='membership'",
    "CREATE INDEX IF NOT EXISTS audit_sender ON audit_events(scope,sender,id)",
    "CREATE INDEX IF NOT EXISTS audit_message ON audit_events(scope,mid) WHERE mid IS NOT NULL",
    `CREATE TRIGGER IF NOT EXISTS prune_audit AFTER DELETE ON messages
        BEGIN DELETE FROM audit_events WHERE scope=OLD.scope AND mid=OLD.mid AND event IN ('message','ai'); END`,
    "CREATE INDEX IF NOT EXISTS audit_time ON audit_events(recorded)",
];

export async function audit(
    db: D1Database,
    { scope, sender, mid, rev }: Target,
    event: Event,
    detail: Record<string, unknown>,
    occurred = Math.floor(Date.now() / 1000),
) {
    try {
        await db.prepare(
            "INSERT OR IGNORE INTO audit_events(scope,sender,mid,rev,event,detail,occurred) VALUES(?,?,?,?,?,?,?)",
        ).bind(scope, sender, mid ?? null, rev ?? null, event, JSON.stringify(detail), occurred).run();
    } catch {
        console.warn("Audit write failed", event);
    }
}
