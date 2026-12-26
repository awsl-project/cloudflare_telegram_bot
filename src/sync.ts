import { refreshDays } from "../shared/admin";

const ids = { wiki: 6, groups: 7 };

export async function syncTimes(db: D1Database, kind: keyof typeof ids) {
    const value = await db.prepare("SELECT value FROM settings WHERE id=?").bind(ids[kind]).first<string>("value");
    const times: Record<string, number> = JSON.parse(value ?? "{}");
    const cutoff = Date.now() - refreshDays * 86400000;
    return {
        times,
        due: (key: string) => !times[key] || times[key] <= cutoff,
        save: (patch: Record<string, number | null>) =>
            db
                .prepare(
                    `INSERT INTO settings(id,value) VALUES(?,json_patch('{}',?))
             ON CONFLICT(id) DO UPDATE SET value=json_patch(settings.value,?)`,
                )
                .bind(ids[kind], JSON.stringify(patch), JSON.stringify(patch)),
    };
}
