import { Telegraf } from "telegraf";
import { registerMessages } from "./messages/ingest";
import { registerWelcome } from "./welcome";
import type { Bindings } from "./type";
import { registerCommands } from "./commands/telegram";

export function newTelegramBot(env: Bindings, token: string) {
    const bot = new Telegraf(token);
    bot.catch((error) => {
        throw error;
    });
    registerWelcome(bot, env);
    registerMessages(bot, env);
    registerCommands(bot, env);
    return bot;
}
