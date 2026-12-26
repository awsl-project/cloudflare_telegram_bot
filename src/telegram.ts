import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import type { Update } from "telegraf/types";
import { getTelegramTokens, telegramPrefix, webhookPath, webhookSecret } from "./utils";
import { Telegraf } from "telegraf";
import { registerMessages } from "./messages/ingest";
import { registerWelcome } from "./welcome";
import type { Bindings, HonoCustomType } from "./type";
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

export const telegramWebhooks = new Hono<HonoCustomType>();

telegramWebhooks.post(`${telegramPrefix}:key`, async (c) => {
    if (!/^[a-f0-9]{32}$/.test(c.req.param("key"))) return c.notFound();
    const token = getTelegramTokens(c.env).find((t) => webhookPath(t) === c.req.path);
    if (!token) return c.notFound();
    const secret = c.req.header("X-Telegram-Bot-Api-Secret-Token") ?? "";
    if (!/^[a-f0-9]{64}$/.test(secret) || !timingSafeEqual(Buffer.from(secret), Buffer.from(webhookSecret(token))))
        return c.text("Unauthorized", 401, { "X-Webhook-Channel": "telegram" });
    await newTelegramBot(c.env, token).handleUpdate(await c.req.json<Update>());
    return c.body(null);
});
