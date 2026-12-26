import { syncDiscord } from "../discord/commands";
import type { BotStatus } from "../../shared/admin";
import { Hono } from "hono";
import type { Bindings, HonoCustomType } from "../type";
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

export const telegramPrefix = "/webhook/telegram/";
const webhookUrl = (host: string, index: number) => `https://${host}${telegramPrefix}${index}`;

async function initialize(env: Bindings, host: string) {
    const clients = getTelegramTokens(env).map(token => new Telegram(token));
    if (!clients.length) throw new Error("No bot configured");
    if (env.TELEGRAM_WEBHOOK_HOST) {
        const probe = await fetch(webhookUrl(host, 0), {
            method: "POST",
            redirect: "manual",
            signal: AbortSignal.timeout(5000),
        });
        if (probe.status !== 401 || probe.headers.get("X-Webhook-Channel") !== "telegram")
            throw new Error("Telegram webhook route is not ready");
    }
    await setup(env.DB);
    for (const [index, bot] of clients.entries()) {
        const ok = await bot.setWebhook(webhookUrl(host, index), {
            secret_token: webhookSecret(bot.token),
            allowed_updates: ["message", "edited_message", "chat_member", "callback_query"],
        });
        if (!ok) throw new Error("Webhook registration failed");
    }
    if (!(await syncMenus(env))) throw new Error("Command registration failed");
    for (const bot of clients) await releaseDisabledGroups(env, bot);
    return clients;
}

export async function migrateWebhook(env: Bindings) {
    const host = env.TELEGRAM_WEBHOOK_HOST;
    if (!host || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) return;
    const previous = await env.DB.prepare("SELECT value FROM settings WHERE id=5").first<string>("value");
    const target = webhookUrl(host, 0);
    if (previous && JSON.parse(previous).target === target) return;
    const clients = await initialize(env, host);
    let pending = 0;
    for (const [i, client] of clients.entries()) {
        const info = await client.getWebhookInfo();
        if (info.url !== webhookUrl(host, i) || !(await client.getMyCommands()).length)
            throw new Error("Telegram verification failed");
        pending += info.pending_update_count;
    }
    await env.DB.prepare("INSERT OR REPLACE INTO settings(id,value) VALUES(5,?)")
        .bind(JSON.stringify({ target, bots: clients.length, pending, verified: Date.now() })).run();
    console.log("Telegram webhook verified");
}

bots.post("/init", async (c) => {
    const { env } = c;
    if (!env.DB) return c.text("Missing D1 binding DB", 503);
    if (!getTelegramTokens(env).length) return c.text("No bot configured", 503);
    const clients = await initialize(env, env.TELEGRAM_WEBHOOK_HOST || new URL(c.req.url).host).catch(() => null);
    if (!clients) return c.text("Telegram initialization failed", 502);
    return c.json({ message: `webhooks set for ${clients.length} bots` });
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
