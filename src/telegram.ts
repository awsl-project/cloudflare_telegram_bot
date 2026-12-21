import { Telegraf, Context as TgContext } from "telegraf";
import { registerMessages } from "./messages/ingest";
import { registerWelcome } from "./welcome";
import { Context } from "hono";

import { HonoCustomType } from "./type";

const COMMANDS = [
    {
        command: "start",
        description: "开始使用",
    },
    {
        command: "awsl",
        description: "awsl 随机一图",
    },
    {
        command: "moyuban",
        description: "摸鱼办提醒",
    },
];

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

    bot.command("start", (ctx) =>
        ctx.reply("欢迎使用本机器人\n\n" + COMMANDS.map((c) => `/${c.command}: ${c.description}`).join("\n")),
    );

    const send_awsl = async (ctx: TgContext) => {
        const res = await fetch(`${c.env.API_URL}/v2/random`);
        return await ctx.reply(await res.text());
    };
    bot.command("awsl", send_awsl);

    const send_moyu = async (ctx: TgContext) => {
        const res = await fetch(c.env.MOYU_URL);
        return await ctx.reply(await res.text());
    };
    bot.command("moyuban", send_moyu);

    return bot;
}

export async function initTelegramBotCommands(bot: Telegraf) {
    await bot.telegram.setMyCommands(COMMANDS);
}
