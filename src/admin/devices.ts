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
    await c.env.DB.prepare("INSERT OR REPLACE INTO subscriptions(id,device,data) VALUES(?,?,?)")
        .bind(id, String(device).slice(0, 64), JSON.stringify(subscription))
        .run();
    return c.json({ id });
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
