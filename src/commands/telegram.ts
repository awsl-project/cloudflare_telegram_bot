import { chinese } from "../language";
import { Telegram, type Telegraf } from "telegraf";
import { commandName, type Catalog } from "../../shared/commands";
import type { Bindings } from "../type";
import { botId, telegramGroups } from "../profiles";
import { catalog } from "./catalog";
import { invoke } from "./webhook";

function registry({ commands }: Catalog, zh=true) {
    const enabled = new Map(commands.filter((c) => c.enabled).map((c) => [c.command, c]));
    const entries = [
        { command: "start", description: zh ? "开始使用" : "Get started" },
        ...Array.from(enabled.values(), ({ command, description }) => ({ command, description })),
    ];
    return { entries, enabled };
}

export async function syncMenu(env: Bindings, token: string, current?: Catalog) {
    const { entries } = registry(current ?? (await catalog(env, botId(token))));
    return new Telegram(token).setMyCommands(entries).catch(() => false);
}

export async function resetMenu(env: Bindings, token: string) {
    if (!await syncMenu(env, token)) return false;
    const client = new Telegram(token);
    const scopes = [
        { type: "default" },
        { type: "all_private_chats" },
        { type: "all_group_chats" },
        { type: "all_chat_administrators" },
        ...telegramGroups(env, botId(token)).flatMap(({ id }) => [
            { type: "chat", chat_id: Number(id) },
            { type: "chat_administrators", chat_id: Number(id) },
        ] as const),
    ] as const;
    for (const scope of scopes) {
        for (const language_code of ["", "zh", "en"]) {
            if (scope.type === "default" && !language_code) continue;
            if (!await client.deleteMyCommands({ scope, language_code }).catch(() => false)) return false;
        }
    }
    return true;
}

export function registerCommands(bot: Telegraf, env: Bindings) {
    bot.use(async (ctx, next) => {
        try {
            await next();
        } catch (error) {
            console.warn("Telegram command failed");
            return await ctx.reply(chinese(ctx.from?.language_code) ? "命令执行失败，请稍后重试。" : "Command failed. Please try again later.");
        }
    });

    bot.command("ping", (ctx) => ctx.reply("pong"));

    bot.command(commandName, async (ctx) => {
        const zh = chinese(ctx.from?.language_code);
        const { entries, enabled } = registry(await catalog(env, String(ctx.botInfo.id)), zh);
        if (ctx.command === "start")
            return ctx.reply(
                (zh ? "欢迎使用本机器人\n\n" : "Welcome! Available commands\n\n") + entries.map((c) => `/${c.command}: ${c.description}`).join("\n"),
            );
        const command = enabled.get(ctx.command);
        if (!command) return;
        const result = await invoke(command, ctx.payload);
        return command.reply === "photo" ? ctx.replyWithPhoto(result) : ctx.reply(result);
    });
}
