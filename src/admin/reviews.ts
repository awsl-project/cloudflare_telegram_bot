import { ensureMembers } from "../messages/actor";
import { reviewActors, type StoredActor } from "./actors";
import { ensureActorColumn } from "../database";
import { removeDiscord } from "../discord/messages";
import { nicknameSql } from "../groups";
import { audit } from "../audit";
import { Hono } from "hono";
import type { HonoCustomType } from "../type";
import { remove, selection, target, type Review } from "./moderation";
import { history, mask, type Incoming } from "../messages/store";
import { classify, report } from "../moderation";
import { resolveScope, scopedSettings } from "../profiles";

export const reviews = new Hono<HonoCustomType>();

reviews.post("/messages/classify", async (c) => {
    const input = await c.req.json<{ scope: string; mid: number; enqueue: true; rev: number }>().catch(() => null);
    if (
        typeof input?.scope !== "string" ||
        !/^\d+:-\d+$/.test(input.scope) ||
        input.enqueue !== true ||
        !Number.isSafeInteger(input.mid) ||
        input.mid <= 0
    )
        return c.text("Invalid message", 400);
    const { scope, mid } = input;
    const env = c.env;
    const access = await resolveScope(env, scope);
    if (!access?.moderate) return c.text("Moderation unavailable", 403);
    const m = await env.DB.prepare("SELECT * FROM messages WHERE scope=? AND mid=? AND sender!='Bot' AND deleted_at IS NULL")
        .bind(scope, mid)
        .first<Incoming>();
    if (!m?.body) return c.text("Message unavailable", 404);
    if (input.rev !== m.rev || m.sent <= Date.now() / 1000 - 172800)
        return c.text("Message changed or expired", 409);
    const config = await scopedSettings(env, access.owner, access.chat);
    const trace = { model: env.config.ai.model };
    const result = await classify(env, m.body, config, m.scope, trace).catch(() => null);
    if (!result) {
        await audit(env.DB, m, "ai", { ...trace, manual: true, result: "classification_failed" });
        return c.text("Classification unavailable", 502);
    }
    const decision = { ...result, reason: mask(result.reason).slice(0, 240) };
    const flagged = result.kind === "ad" || result.kind === "scam";
    const pushes = flagged ? await report(env, m, decision) : null;
    const outcome = !flagged ? "not_flagged" : pushes === null ? "superseded" : "review_created";
    await audit(env.DB, m, "ai", {
        ...trace, manual: true, kind: result.kind, confidence: result.confidence, result: outcome, pushes,
    });
    if (flagged && pushes === null) return c.text("Review changed", 409);
    return c.json({ ...decision, queued: flagged });
});

reviews.get("/reviews/:id", async (c) => {
    await ensureActorColumn(c.env.DB);
    await ensureMembers(c.env.DB);
    const r = await c.env.DB.prepare(`SELECT *,created AS sent,status AS state,${nicknameSql} AS nickname,
        (SELECT identity FROM member_profiles p WHERE p.scope=reviews.scope AND p.id=reviews.sender) AS identity
        FROM reviews WHERE id=?`)
        .bind(c.req.param("id"))
        .first<Review & StoredActor & { state: string }>();
    if (!r || r.created <= Date.now() / 1000 - 86400) return c.text("Review expired", 410);
    const [review] = await reviewActors(c.env, [r]);
    const source = await c.env.DB.prepare("SELECT topic FROM messages WHERE scope=? AND mid=?")
        .bind(r.scope, r.mid)
        .first<{ topic: number | null }>();
    const context = source ? await history(c.env.DB, r.scope, source.topic, r.mid, 4) : [];
    const { results } = await c.env.DB.prepare(`SELECT id AS sender,identity FROM member_profiles WHERE scope=?
        AND id IN (SELECT value FROM json_each(?))`).bind(r.scope, JSON.stringify(context.map(m => m.sender)))
        .all<{sender:string;identity:string}>();
    const actors = new Map(results.map(p => [p.sender, JSON.parse(p.identity)]));
    const detail = { ...review, topic: source?.topic, context:context.map(m=>({...m,actor:actors.get(m.sender)})) };
    if (r.scope.startsWith("discord:") || r.status !== "pending") return c.json(detail);
    const { ids, version } = await selection(c.env.DB, r);
    const canBan = !!(await target(c.env, r));
    return c.json({ ...detail, removal: { count: ids.length, version, canBan } });
});

reviews.post("/reviews/:id", async (c) => {
    const id = c.req.param("id");
    const input = await c.req.json<{ action: string; version?: string; ban?: boolean }>().catch(() => null);
    if (!input) return c.text("Invalid action", 400);
    const { action, version, ban } = input;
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
    if (action !== "deleted") {
        await audit(db, r, "review", { action });
        return c.json({ ok: true });
    }
    const status = r.scope.startsWith("discord:")
        ? await removeDiscord(c.env, { ...r, mid: String(r.mid) }, version, ban).catch(() => 502 as const)
        : await remove(c.env, r, version, ban).catch(() => 502 as const);
    await audit(db, r, "review", { action, bulk: !!version, ban: !!ban, status });
    if (status !== 200) {
        await db
            .prepare("UPDATE reviews SET status='pending' WHERE id=? AND status='deleting'")
            .bind(id)
            .run();
        return c.text("Moderation failed", status);
    }
    return c.json({ ok: true });
});
