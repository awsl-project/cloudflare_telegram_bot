import { application } from "../discord/rest";
import { saveConfig } from "../config";
import { createHash } from "node:crypto";
import { syncDiscord } from "../discord/commands";
import { Hono } from "hono";
import type { Bindings, HonoCustomType } from "../type";
import { Telegram } from "telegraf";
import { getTelegramTokens, webhookPath, webhookSecret } from "../utils";
import { databaseStatus, setup } from "../database";
import { botToken, migrateBots, profile, resolveScope, telegramGroups, validateRules } from "../profiles";
import { effectiveRules, type Overrides, type BotStatus } from "../../shared/admin";
import { settings } from "../settings";
import { syncMenu } from "../commands/telegram";
import { audit } from "../audit";
import { isMuted, releaseDisabledGroups, verificationStatus, Verification } from "../verification";

export const bots = new Hono<HonoCustomType>();

bots.post("/verification/timeout", async (c) => {
    const input = await c.req.json<{ scope: string; user: number; mid: number }>().catch(() => null);
    if (typeof input?.scope !== "string" || !/^\d+:-\d+$/.test(input.scope) ||
        !Number.isSafeInteger(input.user) || input.user <= 0 || !Number.isSafeInteger(input.mid) || input.mid <= 0)
        return c.text("Invalid verification", 400);
    const { scope, user, mid } = input;
    const access = await resolveScope(c.env, scope);
    if (!access?.verify) return c.text("Verification disabled", 403);
    const api = new Telegram(access.token);
    const chat = Number(access.chat);
    const member = await api.getChatMember(chat, user).catch(() => null);
    if (!member) return c.text("Member unavailable", 502);
    if (member.user.id !== user || member.user.is_bot || !isMuted(member))
        return c.text("Member changed", 409);
    const db = c.env.DB;
    const row = await db.prepare(`
        UPDATE verifications SET status='verifying',updated_at=unixepoch()
        WHERE bot_id=? AND chat_id=? AND user_id=? AND message_id=?
        AND status='pending' AND updated_at<=unixepoch()-300 RETURNING challenge
    `).bind(Number(access.bot), chat, user, mid).first<{ challenge: string }>();
    if (!row) return c.text("Verification changed", 409);
    const removed = await api.banChatMember(chat, user, Math.floor(Date.now()/1000)+300).catch(() => false);
    await new Verification(db, api, chat, user).transition(row.challenge, "verifying", removed ? "expired" : "pending");
    await audit(db, { scope, sender: String(user), mid }, "verification",
        { result: removed ? "timeout_removed" : "timeout_failed" });
    return removed ? c.json({ ok: true }) : c.text("Removal failed", 502);
});

bots.post("/setup", async (c) => {
    if (await databaseStatus(c.env.DB) === "ready") return c.json({ ok: true });
    await setup(c.env.DB);
    await migrateBots(c.env);
    return c.json({ ok: true });
});

const webhookUrl = (host: string, token: string) => "https://" + host + webhookPath(token);

async function initialize(env: Bindings, host: string, selected?: string) {
    const tokens = selected ? [selected] : getTelegramTokens(env);
    if (!tokens.length) throw new Error("No bot configured");
    const urls = tokens.map((token) => webhookUrl(host, token));
    const fingerprint = createHash("sha256")
        .update(JSON.stringify([...urls].sort()))
        .digest("hex");
    if (!selected) {
        const previous = await env.DB.prepare(
            "SELECT json_extract(value,'$.fingerprint') AS hash FROM settings WHERE id=5",
        ).first("hash");
        if (previous === fingerprint) return;
    }
    if (host !== "localhost") {
        for (const url of urls) {
            const probe = await fetch(url, {
                method: "POST",
                redirect: "manual",
                signal: AbortSignal.timeout(5000),
            });
            if (probe.status !== 401 || probe.headers.get("X-Webhook-Channel") !== "telegram")
                throw new Error("Telegram webhook route is not ready");
        }
    }
    await setup(env.DB);
    const clients = tokens.map((token) => new Telegram(token));
    for (const [i, bot] of clients.entries()) {
        const ok = await bot.setWebhook(urls[i], {
            secret_token: webhookSecret(bot.token),
            allowed_updates: ["message", "edited_message", "chat_member", "callback_query"],
        });
        if (!ok) throw new Error("Webhook registration failed");
    }
    for (const token of tokens) if (!(await syncMenu(env, token))) throw new Error("Command registration failed");
    for (const bot of clients) await releaseDisabledGroups(env, bot);
    let pending = 0;
    for (const [i, bot] of clients.entries()) {
        const info = await bot.getWebhookInfo();
        if (info.url !== urls[i] || !(await bot.getMyCommands()).length)
            throw new Error("Telegram verification failed");
        pending += info.pending_update_count;
    }
    if (selected) return clients;
    await env.DB.prepare("INSERT OR REPLACE INTO settings(id,value) VALUES(5,?)")
        .bind(JSON.stringify({ fingerprint, bots: clients.length, pending, verified: Date.now() }))
        .run();
    console.log("Telegram webhook verified");
    return clients;
}

export async function migrateWebhook(env: Bindings) {
    const host = env.config.host;
    if (!env.config.telegram.length || !host || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) return;
    await initialize(env, host);
}

bots.post("/init", async (c) => {
    const { env } = c;
    if (!env.DB) return c.text("Missing D1 binding DB", 503);
    const token = botToken(env, c.req.query("bot") ?? "");
    if (!token) return c.notFound();
    const host = new URL(c.req.url).hostname;
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) && host !== "localhost") return c.text("Invalid host",400);
    const clients = await initialize(env, host, token).catch(
        () => null,
    );
    if (!clients) return c.text("Telegram initialization failed", 502);
    if(host !== env.config.host && host !== "localhost" && !await saveConfig(env, {...env.config,host}))
        return c.text("Configuration changed",409);
    return c.json({ message: `webhooks set for ${clients.length} bots` });
});

bots.get("/status", async (c) => {
    const token = botToken(c.env, c.req.query("bot") ?? "");
    if (!token) return c.notFound();
    const bot = new Telegram(token);
    const { url, ...info } = await bot.getWebhookInfo();
    const commands = await bot.getMyCommands();
    return c.json({
        commands,
        info: { ...info, configured: !!url },
        verification: c.req.query("verification") === "1" ? await verificationStatus(c.env, bot) : undefined,
    } satisfies BotStatus);
});

bots.post("/discord/sync", async (c) => {
    const synced = await syncDiscord(c.env, c.req.query("bot") ?? "", c.req.query("reset") === "1").catch(() => false);
    return c.json({ synced }, synced ? 200 : 502);
});

bots.post("/discord/connect", async (c) => {
    const bot = c.req.query("bot") ?? "";
    const saved = c.env.config.discord.find((app) => app.key === bot);
    if (!saved) return c.notFound();
    const { id, token, publicKey } = saved;
    const app = token && await application(token).catch(() => null);
    if (!app || app.id !== id || !publicKey || app.verify_key !== publicKey)
        return c.json({ state: "disabled" });
    const url = new URL("/webhook/discord", c.req.url).href;
    return c.json({ state: app.interactions_endpoint_url === url ? "connected" : "endpoint" });
});

bots.put("/bots/:id", async (c) => {
    const id = c.req.param("id");
    const token = botToken(c.env, id);
    if (!token) return c.notFound();
    const input = await c.req
        .json<{ version: string; name?: string; group?: string; rules?: Overrides; libraries?: string[] }>()
        .catch(() => null);
    if (
        !input ||
        typeof input.version !== "string" ||
        Object.keys(input).some((k) => !["version", "group", "rules", "libraries","name"].includes(k))
    )
        return c.text("Invalid update", 400);
    const current = await profile(c.env, id);
    if (current.version !== input.version) return c.text("Profile changed", 409);
    if (input.name !== undefined) {
        if (typeof input.name !== "string" || !input.name.trim() || input.name.length > 64 || Object.keys(input).length !== 2)
            return c.text("Invalid bot name", 400);
        const saved = await c.env.DB.prepare(`UPDATE bot_profiles SET profile=json_set(profile,'$.name',?,'$.version',?)
            WHERE id=? AND json_extract(profile,'$.version')=?`)
            .bind(input.name.trim(),crypto.randomUUID(),id,input.version).run();
        return saved.meta.changes ? c.json({ok:true}) : c.text("Profile changed",409);
    }
    const next = { ...current, version: crypto.randomUUID(), groups: { ...current.groups } };
    const chats = telegramGroups(c.env,id);
    if (input.libraries !== undefined) {
        const allowed = (await settings(c.env.DB)).libraries.map((lib) => lib.id);
        if (
            input.group !== undefined ||
            input.rules !== undefined ||
            !Array.isArray(input.libraries) ||
            !input.libraries.every((key) => typeof key === "string" && allowed.includes(key))
        )
            return c.text("Invalid libraries", 400);
        next.libraries = [...new Set(input.libraries)];
    } else {
        let rules;
        try {
            rules = validateRules(input.rules);
        } catch {
            return c.text("Invalid rules", 400);
        }
        if (input.group !== undefined) {
            if (!chats.some((g) => g.id === input.group)) return c.text("Unknown group", 400);
            if (Object.keys(rules).length) next.groups[input.group] = rules;
            else delete next.groups[input.group];
        } else {
            next.rules = {
                ...current.rules,
                ...rules,
                switches: { ...current.rules.switches, ...rules.switches },
            };
        }
    }
    const result = await c.env.DB.prepare(
        `UPDATE bot_profiles SET profile=json_set(profile,
            '$.version',?, '$.rules',json(?), '$.groups',json(?), '$.libraries',json(?))
        WHERE id=? AND json_extract(profile,'$.version')=?`,
    )
        .bind(
            next.version,
            JSON.stringify(next.rules),
            JSON.stringify(next.groups),
            JSON.stringify(next.libraries),
            id,
            input.version,
        )
        .run();
    if (!result.meta.changes) return c.text("Profile changed", 409);
    const disabled = chats.some(
        (g) => effectiveRules(current, g.id).switches.verify && !effectiveRules(next, g.id).switches.verify,
    );
    let released = true;
    if (disabled)
        await releaseDisabledGroups(c.env, new Telegram(token)).catch(() => {
            released = false;
        });
    return c.json({ released });
});
