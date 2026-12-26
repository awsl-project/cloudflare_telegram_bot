import { botToken } from "../profiles";
import { Hono } from "hono";
import type { HonoCustomType } from "../type";
import { createHash } from "node:crypto";
import { notify, validSubscription, vapid } from "../moderation/push";

export const devices = new Hono<HonoCustomType>();

devices.post("/devices", async (c) => {
    const { subscription, device } = await c.req.json<{
        subscription: import("web-push").PushSubscription;
        device: string;
    }>();
    if (!vapid(c.env) || !validSubscription(subscription)) return c.text("Invalid subscription", 400);
    const id = createHash("sha256").update(subscription.endpoint).digest("hex");
    await c.env.DB.prepare(
        "INSERT INTO subscriptions(id,device,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET device=excluded.device, data=json_set(excluded.data,'$.muted',json(coalesce(json_extract(subscriptions.data,'$.muted'),'{}')))",
    )
        .bind(
            id,
            String(device).slice(0, 64),
            JSON.stringify({ endpoint: subscription.endpoint, keys: subscription.keys }),
        )
        .run();
    return c.json({ id });
});

devices.put("/devices/:id/bots/:bot", async (c) => {
    const { id, bot } = c.req.param();
    if (!botToken(c.env, bot) || !/^\d+$/.test(bot)) return c.notFound();
    const input = await c.req.json<{ enabled: boolean }>().catch(() => null);
    if (typeof input?.enabled !== "boolean") return c.text("Invalid preference", 400);
    const result = await c.env.DB.prepare("UPDATE subscriptions SET data=json_patch(data,?) WHERE id=?")
        .bind(JSON.stringify({ muted: { [bot]: input.enabled ? null : true } }), id)
        .run();
    return result.meta.changes ? c.json({ ok: true }) : c.notFound();
});

devices.delete("/devices/:id", async (c) => {
    await c.env.DB.prepare("DELETE FROM subscriptions WHERE id=?").bind(c.req.param("id")).run();
    return c.json({ ok: true });
});

devices.post("/devices/:id/test", async (c) => {
    const ok = await notify(c.env, undefined, c.req.param("id"));
    if (!ok) return c.text("Push failed", 502);
    return c.json({ ok: true });
});
