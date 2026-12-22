import { Hono } from "hono";
import { Telegram } from "telegraf";
import type { HonoCustomType, Bindings } from "../type";
import { getTelegramTokens } from "../utils";
import { catalog, menu, validate } from "./index";
import type { Catalog } from "./types";

export const commands = new Hono<HonoCustomType>();

async function sync(env: Bindings, current: Catalog) {
    const entries = menu(current.commands);
    const results = await Promise.allSettled(
        getTelegramTokens(env).map((token) => new Telegram(token).setMyCommands(entries)),
    );
    return results.length > 0 && results.every((r) => r.status === "fulfilled" && r.value);
}

commands.get("/", async (c) => c.json(await catalog(c.env)));

commands.put("/", async (c) => {
    const input = await c.req.json<Catalog>().catch(() => null);
    if (!input || typeof input.version !== "string") return c.text("Missing version", 400);
    let next: Catalog;
    try {
        next = { version: crypto.randomUUID(), commands: validate(input.commands) };
    } catch {
        return c.text("Invalid command configuration", 400);
    }
    const saved = await c.env.DB.prepare(
        "UPDATE settings SET value=? WHERE id=2 AND json_extract(value,'$.version')=?",
    )
        .bind(JSON.stringify(next), input.version)
        .run();
    if (!saved.meta.changes) return c.text("Command list changed", 409);
    return c.json({ ...next, synced: await sync(c.env, next) });
});

commands.post("/sync", async (c) => c.json({ synced: await sync(c.env, await catalog(c.env)) }));
