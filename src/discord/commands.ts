import type { Bindings } from "../type";
import { catalog } from "../commands/catalog";
import { invoke } from "../commands/webhook";
import { discordChannels } from "../groups";

const api = "https://discord.com/api/v10";

export function discord(env: Bindings, path: string, method = "GET", body?: unknown) {
    if (!env.DISCORD_BOT_TOKEN) throw new Error("Discord bot not configured");
    return fetch(api + path, {
        method,
        headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(10000),
    });
}

export async function syncDiscord(env: Bindings) {
    const guilds = new Set(
        discordChannels(env)
            .filter((c) => c.commands)
            .map((c) => c.id.split(":")[0]),
    );
    if (!env.DISCORD_APPLICATION_ID || !guilds.size) return false;
    const { commands } = await catalog(env);
    const menu = [
        { name: "ping", description: "检查机器人是否在线" },
        ...commands
            .filter((c) => c.enabled)
            .map((c) => ({
                name: c.command,
                description: Array.from(c.description).slice(0, 100).join(""),
                options: c.passArgs ? [{ type: 3, name: "args", description: "命令参数" }] : [],
            })),
    ];
    for (const guild of guilds) {
        const path = `/applications/${env.DISCORD_APPLICATION_ID}/guilds/${guild}/commands`;
        if (!(await discord(env, path, "PUT", menu)).ok) return false;
    }
    return true;
}

export type Interaction = {
    type: number;
    id: string;
    token: string;
    application_id: string;
    guild_id?: string;
    channel_id?: string;
    data?: { name: string; type: number; options?: { name: string; value: string }[] };
};

export function allowed(env: Bindings, event: Interaction) {
    return (
        event.type === 2 &&
        event.data?.type === 1 &&
        !!env.DISCORD_APPLICATION_ID &&
        event.application_id === env.DISCORD_APPLICATION_ID &&
        discordChannels(env).some((c) => c.commands && c.id === event.guild_id + ":" + event.channel_id)
    );
}

export const denied = { type: 4, data: { flags: 64, content: "这个频道未启用此命令。" } };

async function run(env: Bindings, event: Interaction) {
    if (event.data?.name === "ping") return "pong";
    const { commands } = await catalog(env);
    const command = commands.find((c) => c.enabled && c.command === event.data?.name);
    if (!command) return "命令已停用。";
    return invoke(command, event.data?.options?.find((o) => o.name === "args")?.value ?? "");
}

export async function respond(env: Bindings, event: Interaction, gateway = false) {
    const token = encodeURIComponent(event.token);
    const headers = { "Content-Type": "application/json" };
    if (gateway) {
        const ok = allowed(env, event);
        const ack = await fetch(`${api}/interactions/${event.id}/${token}/callback`, {
            method: "POST",
            headers,
            body: JSON.stringify(ok ? { type: 5 } : denied),
            redirect: "error",
        });
        if (!ok || !ack.ok) return;
    }
    const text = await run(env, event).catch(() => "命令执行失败，请稍后重试。");
    const reply = await fetch(`${api}/webhooks/${event.application_id}/${token}/messages/@original`, {
        method: "PATCH",
        headers,
        redirect: "error",
        body: JSON.stringify({ content: text.slice(0, 2000), allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(10000),
    });
    if (!reply.ok) throw new Error("Discord reply failed");
}
