import { isDiscordBot } from "../../shared/groups";
import { Hono } from "hono";
import type { HonoCustomType } from "../type";
import type { Catalog } from "../../shared/commands";
import { askConflict, catalog, replaceCatalog, validate } from "./catalog";
import { botToken } from "../profiles";
import { discordChannels } from "../groups";
import { resetMenu, syncMenu } from "./telegram";

export const commands = new Hono<HonoCustomType>();

commands.use("*", async (c, next) => {
    const id = c.req.query("bot") ?? "";
    if (botToken(c.env, id) || (isDiscordBot(id) && discordChannels(c.env, id).length)) return next();
    return c.text("Unknown bot", 404);
});

commands.get("/", async (c) => c.json(await catalog(c.env, c.req.query("bot")!)));

commands.put("/", async (c) => {
    const input = await c.req.json<Catalog>().catch(() => null);
    if (!input || typeof input.version !== "string") return c.text("Missing version", 400);
    let next: Catalog;
    try {
        next = { version: crypto.randomUUID(), commands: validate(input.commands) };
    } catch {
        return c.text("Invalid command configuration", 400);
    }
    const id = c.req.query("bot")!;
    if (isDiscordBot(id) && discordChannels(c.env, id).some((g) => g.ask)) {
        const conflict = askConflict(next.commands);
        if (conflict) return c.text(conflict, 422);
    }
    if (!(await replaceCatalog(c.env.DB, input.version, next, id))) return c.text("Command list changed", 409);
    return c.json({ ...next, synced: !isDiscordBot(id) && (await syncMenu(c.env, botToken(c.env, id)!, next)) });
});

commands.post("/sync", async (c) => {
    const token = botToken(c.env, c.req.query("bot")!);
    if (!token) return c.notFound();
    const sync = c.req.query("reset") === "1" ? resetMenu : syncMenu;
    return c.json({ synced: await sync(c.env, token) });
});
