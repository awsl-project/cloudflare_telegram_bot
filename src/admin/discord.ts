import { DiscordAPIError } from "@discordjs/rest";
import { Routes } from "discord-api-types/v10";
import { Hono } from "hono";
import { discordId, discordMessageKey } from "../../shared/groups";
import { audit } from "../audit";
import { discord } from "../discord/rest";
import { discordChannels } from "../groups";
import type { HonoCustomType } from "../type";

export const discordAdmin = new Hono<HonoCustomType>();

discordAdmin.post("/manage", async (c) => {
    const input = await c.req.json<{ id: string; action: string; target: string }>().catch(() => null);
    if (!input || typeof input.target !== "string" || !discordId.test(input.target))
        return c.text("Invalid Discord ID", 400);
    const { id, action, target } = input;
    if (action !== "delete" && action !== "kick" && action !== "ban") return c.text("Invalid action", 400);
    const bot = c.req.query("bot") ?? "";
    const app = c.env.config.discord.find((app) => app.key === bot);
    if (!app?.token || !discordChannels(c.env, bot).some((g) => g.id === id && g.manage))
        return c.text("Management disabled", 403);
    if (action !== "delete" && target === app.id) return c.text("Invalid target", 400);
    const [guild, channel] = id.split(":");
    const rest = discord(app.token);
    const scope = bot + ":" + id;
    const mid = action === "delete" ? discordMessageKey(target) : undefined;
    try {
        if (action === "delete") await rest.delete(Routes.channelMessage(channel, target));
        if (action === "kick") await rest.delete(Routes.guildMember(guild, target));
        if (action === "ban") await rest.put(Routes.guildBan(guild, target), { body: { delete_message_seconds: 0 } });
    } catch (error) {
        const status = error instanceof DiscordAPIError ? error.status : 502;
        return c.text("Discord action failed", status === 403 || status === 404 ? status : 502);
    }
    if (mid) await c.env.DB.prepare("UPDATE messages SET deleted_at=unixepoch() WHERE scope=? AND mid=?")
        .bind(scope, mid).run();
    await audit(c.env.DB, { scope, sender: mid ? "Bot" : target, mid }, action, { manual: true });
    return c.json({ ok: true });
});
