import { DiscordAPIError } from "@discordjs/rest";
import { Routes } from "discord-api-types/v10";
import { Hono } from "hono";
import { textLimits } from "../../shared/admin";
import { discordId, discordMessageKey, libraryKey } from "../../shared/groups";
import { saveDiscordPrompt } from "../discord/prompts";
import { askConflict, catalog } from "../commands/catalog";
import { saveConfig } from "../config";
import { enableServer, servers } from "../discord/servers";
import { audit } from "../audit";
import { discord } from "../discord/rest";
import { discordChannels } from "../groups";
import type { HonoCustomType } from "../type";

export const discordAdmin = new Hono<HonoCustomType>();

discordAdmin.put("/prompt", async (c) => {
    const app = c.env.config.discord.find((a) => a.key === c.req.query("bot"));
    if (!app) return c.notFound();
    const input = await c.req.json<{ guild: string; instructions: string; version: string }>().catch(() => null);
    if (!input || typeof input.guild !== "string" || !discordId.test(input.guild) ||
        typeof input.instructions !== "string" || input.instructions.length > textLimits.instructions ||
        typeof input.version !== "string") return c.text("Invalid server prompt", 400);
    const server = app.key + ":" + input.guild;
    if (!c.env.config.groups.some((g) => g.platform === "discord" && libraryKey(g) === server))
        return c.notFound();
    if (!await saveDiscordPrompt(c.env.DB, server, input.instructions, input.version))
        return c.text("Server prompt changed", 409);
    return c.json({ ok: true });
});

discordAdmin.get("/servers", async (c) => {
    const app = c.env.config.discord.find((a) => a.key === c.req.query("bot"));
    if (!app) return c.notFound();
    const list = await servers(app).catch(() => null);
    if (!list) return c.text("无法读取服务器，请检查 Bot 的连接状态。", 502);
    return c.json(list.map(({ id, name }) => ({ id, name })));
});

discordAdmin.put("/servers", async (c) => {
    const app = c.env.config.discord.find((a) => a.key === c.req.query("bot"));
    if (!app) return c.notFound();
    const input = await c.req.json<{ id: string; revision: string }>().catch(() => null);
    if (!input || typeof input.id !== "string" || !discordId.test(input.id)) return c.text("请检查服务器和频道 ID", 400);
    if (input.revision !== c.env.revision) return c.text("配置已更新，请刷新后重试", 409);
    const conflict = askConflict((await catalog(c.env, app.key)).commands);
    if (conflict) return c.text(conflict, 400);
    const next = structuredClone(c.env.config);
    const result = await enableServer(next, app, input.id).catch(() => null);
    if (result === null) return c.text("无法读取频道，请检查 Bot 的服务器权限。", 502);
    if (!result?.count) return c.text("没有可查看和发言的文字频道。", 400);
    if (!(await saveConfig(c.env, next))) return c.text("配置已更新，请刷新后重试", 409);
    return c.json(result);
});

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
