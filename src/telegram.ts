import { Telegraf } from "telegraf";
import { registerMessages } from "./messages/ingest";
import { registerWelcome } from "./welcome";
import type { Context } from "hono";
import type { HonoCustomType } from "./type";
import { catalog, invoke, menu } from "./commands";

export function newTelegramBot(c: Context<HonoCustomType>, token: string): Telegraf {
    const bot = new Telegraf(token);

    bot.catch((error) => {
        throw error;
    });
    registerWelcome(bot, c.env);
    registerMessages(bot, c.env);

    bot.use(async (ctx, next) => {
        try {
            await next();
        } catch (error) {
            console.warn("Telegram command failed");
            return await ctx.reply("Something went wrong, please try again later");
        }
    });

    bot.command("ping", (ctx) => ctx.reply("pong"));

    bot.command(/^[a-z0-9_]{1,32}$/, async (ctx) => {
        const { commands } = await catalog(c.env);
        if (ctx.command === "start")
            return ctx.reply(
                "欢迎使用本机器人\n\n" +
                    menu(commands)
                        .map((c) => `/${c.command}: ${c.description}`)
                        .join("\n"),
            );
        const command = commands.find((row) => row.enabled && row.command === ctx.command);
        if (!command) return;
        const result = await invoke(command, ctx.payload);
        return command.reply === "photo" ? ctx.replyWithPhoto(result) : ctx.reply(result);
    });

    return bot;
}
