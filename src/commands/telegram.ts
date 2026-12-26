import { Telegram, type Telegraf } from "telegraf";
import { commandName, type Catalog } from "../../shared/commands";
import type { Bindings } from "../type";
import { botId } from "../profiles";
import { catalog } from "./catalog";
import { invoke } from "./webhook";

function registry({ commands }: Catalog) {
    const enabled = new Map(commands.filter((c) => c.enabled).map((c) => [c.command, c]));
    const entries = [
        { command: "start", description: "开始使用" },
        ...Array.from(enabled.values(), ({ command, description }) => ({ command, description })),
    ];
    return { entries, enabled };
}

export async function syncMenu(env: Bindings, token: string, current?: Catalog) {
    const { entries } = registry(current ?? (await catalog(env, botId(token))));
    return new Telegram(token).setMyCommands(entries).catch(() => false);
}

export function registerCommands(bot: Telegraf, env: Bindings) {
    bot.use(async (ctx, next) => {
        try {
            await next();
        } catch (error) {
            console.warn("Telegram command failed");
            return await ctx.reply("Something went wrong, please try again later");
        }
    });

    bot.command("ping", (ctx) => ctx.reply("pong"));

    bot.command(commandName, async (ctx) => {
        const { entries, enabled } = registry(await catalog(env, String(ctx.botInfo.id)));
        if (ctx.command === "start")
            return ctx.reply(
                "欢迎使用本机器人\n\n" + entries.map((c) => `/${c.command}: ${c.description}`).join("\n"),
            );
        const command = enabled.get(ctx.command);
        if (!command) return;
        const result = await invoke(command, ctx.payload);
        return command.reply === "photo" ? ctx.replyWithPhoto(result) : ctx.reply(result);
    });
}
