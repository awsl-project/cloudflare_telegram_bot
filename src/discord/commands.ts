import { Routes, type APIApplicationCommandInteraction as Interaction } from "discord-api-types/v10";
import { discordMessageKey } from "../../shared/groups";
import { mask, topicKey } from "../messages/store";
import { discord } from "./rest";
import { chinese } from "../language";
import type { Bindings } from "../type";
import { askConflict, catalog } from "../commands/catalog";
import { invoke } from "../commands/webhook";
import { discordChannels } from "../groups";

export type { Interaction };

export async function syncDiscord(env: Bindings) {
    const channels = discordChannels(env);
    const guilds = new Set(
        channels
            .filter((c) => c.commands)
            .map((c) => c.id.split(":")[0]),
    );
    if (!env.config.discord.id || !guilds.size) return false;
    const { commands } = await catalog(env);
    if (channels.some((c) => c.commands && c.ask) && askConflict(commands)) return false;
    const menu = [
        {
            name: "ping",
            description: "Check bot status",
            description_localizations: { "zh-CN": "检查机器人是否在线", "zh-TW": "檢查機器人是否在線" },
        },
        ...commands
            .filter((c) => c.enabled)
            .map((c) => ({
                name: c.command,
                description: Array.from(c.description).slice(0, 100).join(""),
                options: c.passArgs
                    ? [
                          {
                              type: 3,
                              name: "args",
                              description: "Command arguments",
                              description_localizations: { "zh-CN": "命令参数", "zh-TW": "命令參數" },
                          },
                      ]
                    : [],
            })),
    ];
    const rest = discord(env.config.discord.token);
    for (const guild of guilds) {
        const ask = channels.some((c) => c.commands && c.ask && c.id.startsWith(guild + ":"));
        const body = ask ? [...menu, {
            name: "ask",
            description: "Ask a question using this channel's knowledge base",
            description_localizations: { "zh-CN": "向此频道的知识库提问" },
            options: [{ type: 3, name: "question", description: "Question", required: true, max_length: 2000 }],
        }] : menu;
        await rest.put(Routes.applicationGuildCommands(env.config.discord.id, guild), { body });
    }
    return true;
}

export function allowed(env: Bindings, event: Interaction) {
    return (
        event.type === 2 &&
        event.data?.type === 1 &&
        !!env.config.discord.id &&
        event.application_id === env.config.discord.id &&
        discordChannels(env).some((c) => c.commands && c.id === event.guild_id + ":" + event.channel_id)
    );
}

const zh = (event: Interaction) => chinese(event.locale || event.guild_locale);
export const denied = (event: Interaction) => ({
    type: 4,
    data: {
        flags: 64,
        content: zh(event) ? "这个频道未启用此命令。" : "This command is unavailable in this channel.",
    },
});

async function run(env: Bindings, event: Interaction) {
    if (event.data?.name === "ping") return "pong";
    const channel = event.guild_id + ":" + event.channel_id;
    if (event.data.name === "ask" && event.data.type === 1 && discordChannels(env).some((c) => c.id === channel && c.ask)) {
        const question = event.data.options?.find((option) => option.name === "question");
        if (!question || !("value" in question) || typeof question.value !== "string" || !question.value.trim())
            return zh(event) ? "请输入问题。" : "Enter a question.";
        const now = Date.now();
        const scope = "discord:" + channel;
        const result = await env.AGENT.getByName(topicKey(scope, null)).ask({
            scope,
            mid: discordMessageKey(event.id),
            rev: now,
            sent: Math.floor(now / 1000),
            title: event.channel_id,
            sender: event.member?.user.id ?? "",
            body: mask(question.value.slice(0, 2000)),
            reply: null,
            topic: null,
        });
        if (!result) throw new Error("Empty answer");
        return result;
    }
    const { commands } = await catalog(env);
    const command = commands.find((c) => c.enabled && c.command === event.data?.name);
    if (!command) return zh(event) ? "命令已停用。" : "This command is disabled.";
    const args = event.data.type === 1 && event.data.options?.find((o) => o.name === "args");
    return invoke(command, args && "value" in args && typeof args.value === "string" ? args.value : "");
}

export async function respond(env: Bindings, event: Interaction) {
    const rest = discord(env.config.discord.token);
    const text = await run(env, event).catch(() =>
        zh(event) ? "命令执行失败，请稍后重试。" : "Command failed. Please try again later.",
    );
    await rest.patch(Routes.webhookMessage(event.application_id, event.token), {
        auth: false,
        body: { content: text.slice(0, 2000), allowed_mentions: { parse: [] } },
    });
}
