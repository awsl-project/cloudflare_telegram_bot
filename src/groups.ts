import { syncTimes } from "./sync";
import { Telegram } from "telegraf";
import { belongsToDiscord, groupKey, type Group } from "../shared/groups";
import type { Bindings } from "./type";
import { getTelegramTokens } from "./utils";

export const groupKeySql = `CASE WHEN scope LIKE 'discord:%' THEN scope ELSE 'telegram:' || substr(scope,instr(scope,':')+1) END`;
export const nicknameSql = `(SELECT json_extract(value, '$."' || ${groupKeySql} || '"') FROM settings
    WHERE id IN (3,4) AND json_extract(value, '$."' || ${groupKeySql} || '"') IS NOT NULL ORDER BY id LIMIT 1)`;

export const groups = (env: Bindings): Group[] => env.config.groups;

export function discordChannels(env: Bindings, bot: string) {
    return groups(env)
        .filter((g) => belongsToDiscord(g, bot))
        .map(({ id, flags: [commands, keep, ask, manage] }) => ({ id, commands, keep, ask, manage }));
}

export async function syncGroupTitles(env: Bindings, force = true) {
    const clients = getTelegramTokens(env).map((token) => new Telegram(token));
    const clock = await syncTimes(env.DB, "groups");
    const due = groups(env).filter((g) => g.platform === "telegram" && (force || clock.due(groupKey(g))));
    const updates: Record<string, string> = {};
    await Promise.all(
        due.map(async (group) => {
            for (const api of clients) {
                if (!group.bots?.includes(api.token.split(":")[0])) continue;
                const chat = await api.getChat(group.id).catch(() => null);
                if (!chat || String(chat.id) !== group.id || !("title" in chat) || !chat.title.trim())
                    continue;
                updates[groupKey(group)] = chat.title;
                return;
            }
        }),
    );
    const keys = Object.keys(updates);
    if (keys.length)
        await env.DB.batch([
            env.DB.prepare(
                `INSERT INTO settings(id,value) VALUES(4,?)
            ON CONFLICT(id) DO UPDATE SET value=json_patch(settings.value,excluded.value)`,
            ).bind(JSON.stringify(updates)),
            clock.save(Object.fromEntries(keys.map((key) => [key, Date.now()]))),
        ]);
    return { updated: keys.length, failed: due.length - keys.length };
}
