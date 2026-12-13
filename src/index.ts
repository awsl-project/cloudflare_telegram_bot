import { Hono } from 'hono'
import type { Update } from 'telegraf/types'

import { HonoCustomType } from './type'
import { getTelegramTokens, webhookSecret } from './utils'
import { newTelegramBot, initTelegramBotCommands } from './telegram'
import { renderAdminPageHtml } from './admin-page'
import { initVerification, releaseDisabledGroups, verificationStatus } from './verification'

const app = new Hono<HonoCustomType>()

// admin auth
app.use('/admin/*', async (c, next) => {
    // check header x-admin-auth
    const adminAuth = c.req.raw.headers.get("x-admin-auth");
    if (
        adminAuth && c.env.ADMIN_SECRET
        &&
        adminAuth.trim() == c.env.ADMIN_SECRET.trim()
    ) {
        return next();
    }
    return c.text("Need Admin Password", 401)
});

app.post("/telegram/webhook/:token_index", async (c) => {
    const { token_index } = c.req.param();
    const token = getTelegramTokens(c)[Number(token_index)];
    if (!token || c.req.header("X-Telegram-Bot-Api-Secret-Token") !== webhookSecret(token)) {
        return c.text("Unauthorized", 401);
    }
    await newTelegramBot(c, token).handleUpdate(await c.req.json<Update>());
    return c.body(null);
});

app.get("/", (c) => {
    return c.html(renderAdminPageHtml());
});

app.post("/admin/init", async (c) => {
    if (!c.env.DB) return c.text("Missing D1 binding DB", 503);
    await initVerification(c.env.DB);
    const domain = new URL(c.req.url).host;
    const tokens = getTelegramTokens(c);
    for (const [index, token] of tokens.entries()) {
        const webhookUrl = `https://${domain}/telegram/webhook/${index}`;
        const bot = newTelegramBot(c, token);
        await bot.telegram.setWebhook(webhookUrl, {
            secret_token: webhookSecret(token),
            allowed_updates: ["message", "chat_member", "callback_query"],
        });
        await initTelegramBotCommands(bot);
        await releaseDisabledGroups(c.env, bot.telegram);
    }
    return c.json({
        message: `webhooks set for ${tokens.length} bots`
    });
});

app.get("/admin/status", async (c) => {
    const tokens = getTelegramTokens(c);
    const res = [];
    for (const token of tokens) {
        const bot = newTelegramBot(c, token);
        const info = await bot.telegram.getWebhookInfo()
        const commands = await bot.telegram.getMyCommands()
        res.push({
            commands,
            info,
            verification: c.req.query("verification") === "1"
                ? await verificationStatus(c.env, bot.telegram) : undefined
        })
    }
    return c.json(res);
});

export default app
