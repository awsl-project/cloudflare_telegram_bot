import { discordId } from "../../shared/groups";
import type { Configuration, DiscordApp } from "../type";

export const discordSchema = "CREATE TABLE IF NOT EXISTS discord_commands (id TEXT PRIMARY KEY, catalog TEXT NOT NULL)";

export function discordApps(app: Omit<DiscordApp, "key">): DiscordApp[] {
    if (!app.id && !app.token) return [];
    if (!discordId.test(app.id)) throw new Error("Discord application ID required for migration");
    return [{ ...app, key: "discord:" + app.id }];
}

export function upgradeDiscord(old: Omit<Configuration, "discord"> & { discord: Omit<DiscordApp, "key"> }): Configuration {
    const discord = discordApps(old.discord);
    for (const group of old.groups) {
        if (group.platform !== "discord") continue;
        if (!discord.length) throw new Error("Discord channel without application");
        group.discordBot = discord[0].key;
    }
    return { ...old, discord };
}

export async function migrateDiscord(
    db: D1Database, previous: string, revision: string, ciphertext: string, bot?: string,
) {
    const tasks = [
        db.prepare(`UPDATE console_config SET revision=?,ciphertext=?,checks=json_set(coalesce(checks,'{}'),'$.discordVersion',2)
            WHERE id=1 AND revision=?`).bind(revision, ciphertext, previous),
        db.prepare(discordSchema),
    ];
    // Only the winner of the revision check may move data, in the same D1 transaction.
    const guard = "EXISTS(SELECT 1 FROM console_config WHERE id=1 AND revision=?)";
    if (bot) {
        const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{ name: string }>();
        const names = new Set(tables.results.map((r) => r.name));
        for (const table of ["messages", "reviews", "audit_events", "member_profiles"]) {
            if (!names.has(table)) continue;
            tasks.push(db.prepare(`UPDATE ${table} SET scope=? || substr(scope,8)
                WHERE scope LIKE 'discord:%:%' AND scope NOT LIKE 'discord:%:%:%' AND ${guard}`).bind(bot, revision));
        }
        if (names.has("settings")) {
            tasks.push(
                db.prepare(`INSERT INTO discord_commands(id,catalog) SELECT ?,value FROM settings WHERE id=2 AND ${guard}`)
                    .bind(bot, revision),
                db.prepare(`UPDATE settings SET value=(SELECT json_group_object(
                    CASE WHEN j.key LIKE 'discord:%' THEN ? || substr(j.key,8) ELSE j.key END, j.value)
                    FROM json_each(settings.value) j) WHERE id IN (3,4) AND ${guard}`).bind(bot, revision),
                db.prepare(`UPDATE settings SET value=(SELECT json_group_object(? || ':' || j.key,j.value)
                    FROM json_each(settings.value) j) WHERE id=9 AND ${guard}`).bind(bot, revision),
                db.prepare(`UPDATE settings SET value=json_set(value,'$.libraries',json((
                    SELECT json_group_array(json(CASE WHEN json_type(lib.value,'$.groups')='array'
                        THEN json_set(lib.value,'$.groups',json((SELECT json_group_array(
                            CASE WHEN g.value LIKE 'discord:%' THEN ? || substr(g.value,8) ELSE g.value END)
                            FROM json_each(lib.value,'$.groups') g)))
                        ELSE lib.value END)) FROM json_each(settings.value,'$.libraries') lib)))
                    WHERE id=1 AND json_type(value,'$.libraries')='array' AND ${guard}`).bind(bot, revision),
            );
        }
    }
    const [updated] = await db.batch(tasks);
    return updated.meta.changes === 1;
}
