import { Hono } from "hono";
import { membership, remove, retryRemoval, selection, target, type Review } from "./moderation";
import { createHash } from "node:crypto";
import type { HonoCustomType } from "../type";
import { getTelegramTokens, chatIds, webhookSecret } from "../utils";
import { setup, settings, defaults } from "../database";
import { history, mask } from "../messages/store";
import { classify } from "../moderation";
import { newTelegramBot } from "../telegram";
import { commands } from "../commands/admin";
import { catalog, menu } from "../commands";
import { releaseDisabledGroups, verificationStatus } from "../verification";
import { notify, validSubscription, vapid } from "../moderation/push";

export const admin = new Hono<HonoCustomType>();

admin.route("/commands", commands);

admin.post("/setup", async (c) => {
    await setup(c.env.DB);
    return c.json({ ok: true });
});

admin.post("/init", async (c) => {
    if (!c.env.DB) return c.text("Missing D1 binding DB", 503);
    await setup(c.env.DB);
    const domain = new URL(c.req.url).host;
    const tokens = getTelegramTokens(c.env);
    for (const [index, token] of tokens.entries()) {
        const webhookUrl = `https://${domain}/telegram/webhook/${index}`;
        const bot = newTelegramBot(c, token);
        await bot.telegram.setWebhook(webhookUrl, {
            secret_token: webhookSecret(token),
            allowed_updates: ["message", "edited_message", "chat_member", "callback_query"],
        });
        await bot.telegram.setMyCommands(menu((await catalog(c.env)).commands));
        await releaseDisabledGroups(c.env, bot.telegram);
    }
    return c.json({
        message: `webhooks set for ${tokens.length} bots`,
    });
});

admin.get("/status", async (c) => {
    const tokens = getTelegramTokens(c.env);
    const res = [];
    for (const token of tokens) {
        const bot = newTelegramBot(c, token);
        const info = await bot.telegram.getWebhookInfo();
        const commands = await bot.telegram.getMyCommands();
        res.push({
            commands,
            info,
            verification:
                c.req.query("verification") === "1" ? await verificationStatus(c.env, bot.telegram) : undefined,
        });
    }
    return c.json(res);
});

admin.get("/summary", async (c) => {
    const db = c.env.DB;
    const ready = !!(await db.prepare("SELECT 1 FROM sqlite_master WHERE name='subscriptions'").first());
    const groups = new Set<string>();
    const lists = [
        c.env.GREET_CHAT_IDS,
        c.env.VERIFY_CHAT_IDS,
        c.env.CONTEXT_CHAT_IDS,
        c.env.AI_CHAT_IDS,
        c.env.AUTO_REPLY_CHAT_IDS,
        c.env.MODERATION_CHAT_IDS,
    ].map(chatIds);
    for (const set of lists) for (const id of set) groups.add(id);
    const config = {
        ready,
        groups: [...groups].map((id) => ({ id, flags: lists.map((s) => s.has(id)) })),
        model: c.env.OPENAI_MODEL || "gpt-4o-mini",
        pushKey: vapid(c.env)?.publicKey,
        bot: c.env.BOT_NAME,
    };
    if (!ready) return c.json(config);
    const [stats, activity, devices] = await db.batch([
        db.prepare(`SELECT (SELECT count(*) FROM reviews WHERE status='pending' AND created>unixepoch()-86400) AS pending,
            (SELECT count(*) FROM reviews WHERE status='deleted' AND modified>unixepoch()-86400) AS removed,
            (SELECT count(*) FROM messages WHERE sent>unixepoch()-86400 AND body IS NOT NULL) AS total,
            (SELECT count(*) FROM verifications WHERE status='pending') AS verifying`),
        db.prepare(`SELECT sent/3600 AS hour,count(*) AS total FROM messages
            WHERE sent>unixepoch()-86400 AND body IS NOT NULL GROUP BY hour ORDER BY hour`),
        db.prepare("SELECT id,device,created FROM subscriptions ORDER BY created DESC"),
    ]);
    return c.json({
        ...config,
        stats: stats.results[0],
        activity: activity.results,
        devices: devices.results,
        settings: await settings(db),
    });
});

admin.post("/settings", async (c) => {
    const input = await c.req.json<typeof defaults>();
    const { days, count, cooldown } = input;
    if (
        ![days, count, cooldown].every((n) => Number.isSafeInteger(n) && n >= 0) ||
        days > 3650 ||
        count > 1000000 ||
        cooldown > 86400
    )
        return c.text("Invalid settings", 400);
    await c.env.DB.prepare("INSERT OR REPLACE INTO settings VALUES (1,?)")
        .bind(JSON.stringify({ days, count, cooldown }))
        .run();
    return c.json({ ok: true });
});

admin.get("/list/:kind", async (c) => {
    const queries: Record<string, string> = {
        reviews: `SELECT id,scope,title,mid,sender,risk,confidence,rescored_kind,created AS sent,
            CASE WHEN created>unixepoch()-86400 THEN body END AS body,
            CASE WHEN created>unixepoch()-86400 THEN reason END AS reason,
            CASE WHEN status='pending' AND created<=unixepoch()-86400 THEN 'expired' ELSE status END AS state FROM reviews`,
        messages: `SELECT m.scope,m.mid,m.title,m.sender,m.body,m.sent,m.reply,m.topic, CASE WHEN m.deleted_at IS NOT NULL THEN 'deleted' END AS state,
            substr(parent.body,1,240) AS quote FROM messages m
            LEFT JOIN messages parent ON parent.scope=m.scope AND parent.mid=m.reply
            WHERE m.body IS NOT NULL`,
        verification: `SELECT bot_id||':'||chat_id AS scope,chat_id AS title,user_id AS sender,status AS state,
            updated_at AS sent, message_id AS mid FROM verifications`,
    };
    const kind = c.req.param("kind");
    if (!Object.hasOwn(queries, kind)) return c.notFound();
    const state = c.req.query("state");
    const term = (c.req.query("q") || "").slice(0, 100);
    const offset = Math.max(0, Number.parseInt(c.req.query("offset") || "0") || 0);
    let sql = "SELECT * FROM (" + queries[kind] + ") WHERE 1";
    const args: string[] = [];
    const author = c.req.query("author");
    if (kind === "messages" && author === "bot") sql += " AND sender='Bot'";
    if (kind === "messages" && author === "human") sql += " AND sender!='Bot'";
    if (state && kind !== "messages") {
        sql += " AND state=?";
        args.push(state);
    }
    if (term) {
        sql +=
            " AND instr(lower(title||' '||sender" +
            (kind === "verification" ? "" : "||' '||coalesce(body,'')") +
            "),lower(?))";
        args.push(term);
    }
    const rows = await c.env.DB.prepare(sql + " ORDER BY sent DESC,mid DESC LIMIT 51 OFFSET ?")
        .bind(...args, offset)
        .all();
    return c.json(rows.results);
});

admin.post("/messages/classify", async (c) => {
    const input = await c.req.json<{ scope: string; mid: number }>().catch(() => null);
    if (
        typeof input?.scope !== "string" ||
        !/^\d+:-\d+$/.test(input.scope) ||
        !Number.isSafeInteger(input.mid) ||
        input.mid <= 0
    )
        return c.text("Invalid message", 400);
    const { scope, mid } = input;
    const [bot, chat] = scope.split(":");
    const env = c.env;
    const token = getTelegramTokens(env).find((t) => t.startsWith(bot + ":"));
    if (!token || !chatIds(env.MODERATION_CHAT_IDS).has(chat))
        return c.text("Moderation unavailable", 403);
    const body = await env.DB.prepare("SELECT body FROM messages WHERE scope=? AND mid=? AND sender!='Bot'")
        .bind(scope, mid)
        .first<string>("body");
    if (!body) return c.text("Message unavailable", 404);
    const recent = chatIds(env.CONTEXT_CHAT_IDS).has(chat) ? await history(env.DB, scope, mid, 5) : [];
    const result = await classify(env, body, recent).catch(() => null);
    if (!result) return c.text("Classification unavailable", 502);
    const { kind, confidence, reason } = result;
    return c.json({ kind, confidence, reason: mask(reason).slice(0, 240) });
});

admin.post("/reviews/:id/score", async (c) => {
    const id = c.req.param("id");
    const env = c.env;
    const r = await env.DB.prepare(
        `SELECT scope,mid,body FROM reviews WHERE id=? AND status='pending'
         AND confidence IS NULL AND created>unixepoch()-86400`,
    ).bind(id).first<{ scope: string; mid: number; body: string }>();
    if (!r?.body) return c.text("Review changed", 409);
    const [bot, chat] = r.scope.split(":");
    if (!getTelegramTokens(env).some((t) => t.startsWith(bot + ":")) || !chatIds(env.MODERATION_CHAT_IDS).has(chat))
        return c.text("Moderation unavailable", 403);
    const recent = chatIds(env.CONTEXT_CHAT_IDS).has(chat) ? await history(env.DB, r.scope, r.mid, 5) : [];
    const result = await classify(env, r.body, recent).catch(() => null);
    if (!result) return c.text("Classification unavailable", 502);
    const { kind, confidence } = result;
    const saved = await env.DB.prepare(
        `UPDATE reviews SET confidence=?,rescored_kind=? WHERE id=? AND status='pending'
         AND confidence IS NULL AND created>unixepoch()-86400`,
    ).bind(confidence, kind, id).run();
    if (!saved.meta.changes) return c.text("Review changed", 409);
    return c.json({ kind, confidence });
});

admin.get("/reviews/:id", async (c) => {
    const r = await c.env.DB.prepare("SELECT *,created AS sent,status AS state FROM reviews WHERE id=?")
        .bind(c.req.param("id"))
        .first<Review>();
    if (!r || r.created <= Date.now() / 1000 - 86400) return c.text("Review expired", 410);
    const { user_id, ...review } = r;
    const context = await history(c.env.DB, r.scope, r.mid, 4);
    if (r.status !== "pending") return c.json({ ...review, context });
    const { ids, version } = await selection(c.env.DB, r);
    const canBan = !!(await target(c.env, r));
    return c.json({ ...review, context, removal: { count: ids.length, version, canBan } });
});

admin.get("/reviews/:id/member", async (c) => {
    const r = await c.env.DB.prepare("SELECT * FROM reviews WHERE id=? AND created>unixepoch()-86400")
        .bind(c.req.param("id"))
        .first<Review>();
    if (!r) return c.text("Review expired", 410);
    const member = await membership(c.env, r);
    return member ? c.json(member) : c.text("Member unavailable", 403);
});

admin.post("/reviews/:id/retry", async (c) => {
    const input = await c.req.json<{ ids: number[]; ban: boolean }>().catch(() => null);
    if (!input || typeof input.ban !== "boolean" || !Array.isArray(input.ids) ||
        !input.ids.length || input.ids.length > 20 || !input.ids.every((id) => Number.isSafeInteger(id) && id > 0))
        return c.text("Invalid selection", 400);
    const r = await c.env.DB.prepare(
        "SELECT * FROM reviews WHERE id=? AND status='deleted' AND created>unixepoch()-86400",
    ).bind(c.req.param("id")).first<Review>();
    if (!r || !input.ids.includes(r.mid)) return c.text("Review changed", 409);
    const result = await retryRemoval(c.env, r, input.ids, input.ban);
    if (!result) return c.text("Invalid targets", 409);
    const ok = (!input.ban || result.member?.permanent) && !result.failed.length;
    return c.json({ ...result, ok: !!ok }, ok ? 200 : 502);
});

admin.post("/reviews/:id", async (c) => {
    const id = c.req.param("id");
    const { action, version, ban } = await c.req.json<{ action: string; version?: string; ban?: boolean }>();
    if (ban !== undefined && typeof ban !== "boolean") return c.text("Invalid ban", 400);
    if (version !== undefined && (typeof version !== "string" || !/^[a-f0-9]{64}$/.test(version)))
        return c.text("Invalid selection", 400);
    if ((ban && !version) || (action !== "deleted" && (version || ban))) return c.text("Invalid action", 400);
    if (!["ignored", "mistake", "deleted"].includes(action)) return c.text("Invalid action", 400);
    const db = c.env.DB;
    const r = await db
        .prepare(
            `UPDATE reviews SET status=?,modified=unixepoch() WHERE id=? AND status='pending'
        AND created>unixepoch()-86400 AND NOT EXISTS (SELECT 1 FROM messages m
            WHERE m.scope=reviews.scope AND m.mid=reviews.mid AND m.rev>reviews.rev) RETURNING *`,
        )
        .bind(action === "deleted" ? "deleting" : action, id)
        .first<Review>();
    if (!r) return c.text("Review changed", 409);
    if (action !== "deleted") return c.json({ ok: true });
    const status = await remove(c.env, r, version, ban).catch(() => 502 as const);
    if (status !== 200) {
        await db.prepare("UPDATE reviews SET status='pending' WHERE id=? AND status='deleting'").bind(id).run();
        return c.text("Moderation failed", status);
    }
    return c.json({ ok: true });
});

admin.post("/devices", async (c) => {
    const { subscription, device } = await c.req.json<{
        subscription: import("web-push").PushSubscription;
        device: string;
    }>();
    if (!vapid(c.env) || !validSubscription(subscription)) return c.text("Invalid subscription", 400);
    const id = createHash("sha256").update(subscription.endpoint).digest("hex");
    await c.env.DB.prepare("INSERT OR REPLACE INTO subscriptions(id,device,data) VALUES(?,?,?)")
        .bind(id, String(device).slice(0, 64), JSON.stringify(subscription))
        .run();
    return c.json({ id });
});

admin.delete("/devices/:id", async (c) => {
    await c.env.DB.prepare("DELETE FROM subscriptions WHERE id=?").bind(c.req.param("id")).run();
    return c.json({ ok: true });
});

admin.post("/devices/:id/test", async (c) => {
    const ok = await notify(c.env, undefined, c.req.param("id"));
    if (!ok) return c.text("Push failed", 502);
    return c.json({ ok: true });
});
