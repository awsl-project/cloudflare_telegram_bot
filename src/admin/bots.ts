import { syncDiscord } from "../discord/commands";
import type { BotStatus } from "../../shared/admin";
import { Hono } from "hono";
import type { HonoCustomType } from "../type";
import { Telegram } from "telegraf";
import { getTelegramTokens, webhookSecret } from "../utils";
import { setup } from "../database";
import { syncMenus } from "../commands/telegram";
import { releaseDisabledGroups, verificationStatus } from "../verification";

export const bots = new Hono<HonoCustomType>();

bots.post("/setup", async (c) => {
    await setup(c.env.DB);
    return c.json({ ok: true });
});

bots.post("/init", async (c) => {
    const { env } = c;
    if (!env.DB) return c.text("Missing D1 binding DB", 503);
    const tokens = getTelegramTokens(env);
    if (!tokens.length) return c.text("No bot configured", 503);
    await setup(env.DB);
    const domain = new URL(c.req.url).host;
    const clients = tokens.map((token) => new Telegram(token));
    for (const [index, bot] of clients.entries()) {
        const ok = await bot.setWebhook(`https://${domain}/telegram/webhook/${index}`, {
            secret_token: webhookSecret(bot.token),
            allowed_updates: ["message", "edited_message", "chat_member", "callback_query"],
        });
        if (!ok) return c.text("Webhook registration failed", 502);
    }
    if (!(await syncMenus(env))) return c.text("Command registration failed", 502);
    for (const bot of clients) await releaseDisabledGroups(env, bot);
    return c.json({ message: `webhooks set for ${tokens.length} bots` });
});

bots.get("/status", async (c) => {
    const tokens = getTelegramTokens(c.env);
    const res: BotStatus[] = [];
    for (const token of tokens) {
        const bot = new Telegram(token);
        const info = await bot.getWebhookInfo();
        const commands = await bot.getMyCommands();
        res.push({
            commands,
            info,
            verification:
                c.req.query("verification") === "1" ? await verificationStatus(c.env, bot) : undefined,
        });
    }
    return c.json(res);
});

bots.post("/discord/sync", async (c) => {
    const synced = await syncDiscord(c.env).catch(() => false);
    return c.json({ synced }, synced ? 200 : 502);
});

bots.post("/discord/connect", async (c) => {
    if (!c.env.DISCORD_GATEWAY) return c.text("Discord Gateway not bound", 503);
    const state = await c.env.DISCORD_GATEWAY.getByName("bot").startGateway();
    return c.json({ state });
});
