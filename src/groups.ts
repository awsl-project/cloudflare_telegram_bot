import { syncTimes } from "./sync";
import { Telegram } from "telegraf";
import { discordId, groupKey, groupFeatures, type Group, type Platform } from "../shared/groups";
import type { Bindings } from "./type";
import { chatIds, getTelegramTokens } from "./utils";

export const groupKeySql = `CASE WHEN scope LIKE 'discord:%' THEN scope ELSE 'telegram:' || substr(scope,instr(scope,':')+1) END`;
export const nicknameSql = `(SELECT json_extract(value, '$."' || ${groupKeySql} || '"') FROM settings
    WHERE id IN (3,4) AND json_extract(value, '$."' || ${groupKeySql} || '"') IS NOT NULL ORDER BY id LIMIT 1)`;

function configured(env: Bindings, platform: Platform) {
    const keys = Object.keys(groupFeatures[platform]) as (
        | keyof typeof groupFeatures.telegram
        | keyof typeof groupFeatures.discord
    )[];
    const lists = keys.map((key) => chatIds(env[key]));
    const ids = new Set(lists.flatMap((list) => [...list]));
    return [...ids]
        .filter((id) => {
            if (platform === "telegram") return true;
            const parts = id.split(":");
            return parts.length === 2 && parts.every((part) => discordId.test(part));
        })
        .map((id) => ({ platform, id, flags: lists.map((list) => list.has(id)) }));
}

export function groups(env: Bindings): Group[] {
    return [...configured(env, "telegram"), ...configured(env, "discord")];
}

export function discordChannels(env: Bindings) {
    return configured(env, "discord").map(({ id, flags: [commands, keep, moderate] }) => ({
        id,
        commands,
        keep,
        moderate,
    }));
}

export async function syncGroupTitles(env: Bindings, force = true) {
    const clients = getTelegramTokens(env).map((token) => new Telegram(token));
    const clock = await syncTimes(env.DB, "groups");
    const due = configured(env, "telegram").filter((g) => force || clock.due(groupKey(g)));
    const updates: Record<string, string> = {};
    await Promise.all(
        due.map(async (group) => {
            for (const api of clients) {
                const chat = await api.getChat(group.id).catch(() => null);
                if (!chat || String(chat.id) !== group.id || !("title" in chat) || !chat.title.trim()) continue;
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
