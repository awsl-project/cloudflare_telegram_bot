import { Hono } from "hono";
import type { HonoCustomType } from "../type";
import type { Catalog } from "../../shared/commands";
import { catalog, replaceCatalog, validate } from "./catalog";
import { syncMenus } from "./telegram";

export const commands = new Hono<HonoCustomType>();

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
    if (!(await replaceCatalog(c.env.DB, input.version, next))) return c.text("Command list changed", 409);
    return c.json({ ...next, synced: await syncMenus(c.env, next) });
});

commands.post("/sync", async (c) => c.json({ synced: await syncMenus(c.env) }));
