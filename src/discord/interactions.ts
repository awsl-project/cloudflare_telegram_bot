import { Buffer } from "node:buffer";
import { Hono } from "hono";
import type { HonoCustomType } from "../type";
import { allowed, denied, respond, type Interaction } from "./commands";

export const interactions = new Hono<HonoCustomType>();

interactions.post("/webhook/discord", async (c) => {
    const key = c.env.config.discord.publicKey;
    if (!key || !/^[a-f0-9]{64}$/i.test(key) || !c.env.config.discord.id) return c.notFound();
    const signature = c.req.header("X-Signature-Ed25519") ?? "";
    const stamp = c.req.header("X-Signature-Timestamp") ?? "";
    if (
        !/^[a-f0-9]{128}$/i.test(signature) ||
        !/^\d+$/.test(stamp) ||
        Math.abs(Date.now() / 1000 - Number(stamp)) > 300
    )
        return c.text("Unauthorized", 401);
    const raw = await c.req.text();
    const publicKey = await crypto.subtle.importKey("raw", Buffer.from(key, "hex"), "Ed25519", false, ["verify"]);
    const valid = await crypto.subtle.verify(
        "Ed25519",
        publicKey,
        Buffer.from(signature, "hex"),
        new TextEncoder().encode(stamp + raw),
    );
    if (!valid) return c.text("Unauthorized", 401);
    const event: Interaction | { type: 1; application_id: string } = JSON.parse(raw);
    if (event.application_id !== c.env.config.discord.id) return c.text("Wrong application", 401);
    if (event.type === 1) return c.json({ type: 1 });
    if (!allowed(c.env, event)) return c.json(denied(event));
    c.executionCtx.waitUntil(respond(c.env, event).catch(() => console.warn("Discord command failed")));
    return c.json({ type: 5 });
});
