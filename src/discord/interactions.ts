import { Buffer } from "node:buffer";
import { Hono } from "hono";
import type { HonoCustomType } from "../type";
import { allowed, denied, respond, type Interaction } from "./commands";

export const interactions = new Hono<HonoCustomType>();

interactions.post("/webhook/discord", async (c) => {
    if (!c.env.config.discord.length) return c.notFound();
    const signature = c.req.header("X-Signature-Ed25519") ?? "";
    const stamp = c.req.header("X-Signature-Timestamp") ?? "";
    if (
        !/^[a-f0-9]{128}$/i.test(signature) ||
        !/^\d+$/.test(stamp) ||
        Math.abs(Date.now() / 1000 - Number(stamp)) > 300
    )
        return c.text("Unauthorized", 401);
    const raw = await c.req.text();
    let event: Interaction | { type: 1; application_id: string };
    try {
        event = JSON.parse(raw);
    } catch {
        return c.text("Invalid interaction", 400);
    }
    const app = c.env.config.discord.find((a) => a.id && a.id === event?.application_id);
    if (!app) return c.text("Wrong application", 401);
    const key = app.publicKey;
    if (!key || !/^[a-f0-9]{64}$/i.test(key)) return c.notFound();
    const publicKey = await crypto.subtle.importKey("raw", Buffer.from(key, "hex"), "Ed25519", false, ["verify"]);
    const valid = await crypto.subtle.verify(
        "Ed25519",
        publicKey,
        Buffer.from(signature, "hex"),
        new TextEncoder().encode(stamp + raw),
    );
    if (!valid) return c.text("Unauthorized", 401);
    if (event.type === 1) return c.json({ type: 1 });
    if (!allowed(c.env, event, app.key)) return c.json(denied(event));
    c.executionCtx.waitUntil(respond(c.env, event).catch(() => console.warn("Discord command failed")));
    return c.json({ type: 5 });
});
