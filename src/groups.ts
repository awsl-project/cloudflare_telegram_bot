import { groupFeatures, type Group } from "../shared/admin";
import type { Bindings } from "./type";
import { chatIds } from "./utils";

export const groupKey = `CASE WHEN scope LIKE 'discord:%' THEN scope ELSE 'telegram:' || substr(scope,instr(scope,':')+1) END`;
export const nickname = `json_extract((SELECT value FROM settings WHERE id=3), '$."' || ${groupKey} || '"')`;

export function discordChannels(env: Bindings) {
    const commands = chatIds(env.DISCORD_CHANNELS);
    const moderation = chatIds(env.DISCORD_MODERATION_CHANNELS);
    const context = chatIds(env.DISCORD_CONTEXT_CHANNELS);
    return [...new Set([...commands, ...moderation, ...context])]
        .filter((id) => /^\d{16,20}:\d{16,20}$/.test(id))
        .map((id) => ({
            id,
            commands: commands.has(id),
            moderate: moderation.has(id),
            keep: context.has(id),
        }));
}

export function groups(env: Bindings): Group[] {
    const keys = Object.keys(groupFeatures) as (keyof typeof groupFeatures)[];
    const lists = keys.map((key) => chatIds(env[key]));
    const telegram = new Set(lists.flatMap((ids) => [...ids]));
    return [
        ...[...telegram].map((id) => ({
            platform: "telegram" as const,
            id,
            flags: lists.map((set) => set.has(id)),
        })),
        ...discordChannels(env).map(({ id, commands, keep, moderate }) => ({
            platform: "discord" as const,
            id,
            flags: [commands, keep, moderate],
        })),
    ];
}
