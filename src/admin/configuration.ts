import { efforts, protocols, supportsTemperature, type Protocol } from "../../shared/ai";
import { Hono } from "hono";
import { Telegram } from "telegraf";
import { generateVAPIDKeys } from "web-push";
import { discordId, groupKey, isDiscordBot, libraryKey } from "../../shared/groups";
import { askConflict, catalog } from "../commands/catalog";
import { endpoint } from "../commands/webhook";
import { saveConfig } from "../config";
import { application } from "../discord/rest";
import { botId, botToken, profile } from "../profiles";
import { settings } from "../settings";
import type { HonoCustomType } from "../type";

export const configuration = new Hono<HonoCustomType>();

configuration.put("/config/:section", async (c) => {
    const env = c.env;
    const section = c.req.param("section");
    const data = await c.req.json<Record<string, string>>().catch(() => null);
    if (
        !data ||
        !Object.values(data).every((v) => typeof v === "string" && v.length <= 4096 && !/[\x00-\x1f]/.test(v))
    )
        return c.text("配置格式有误", 400);
    if (data.revision !== env.revision) return c.text("配置已更新，请刷新后重试", 409);
    const next = structuredClone(env.config);
    const { id = "", token = "", name = "", bot = "" } = data;
    if (name.length > 64 || name !== name.trim()) return c.text("请检查名称", 400);
    let discordKey: string | undefined;
    let telegram: { id: string; username: string; name: string; version?: string } | undefined;

    if (section === "ai") {
        const { url, model, key } = data;
        if (!model?.trim() || model.length > 160 || !url || url.length > 1024)
            return c.text("请填写地址和模型", 400);
        try {
            if (endpoint(url).search) throw new Error();
        } catch {
            return c.text("请输入不含参数的 HTTPS 服务地址", 400);
        }
        const base = url.replace(/\/+$/, "");
        if (base !== next.ai.url.replace(/\/+$/, "") && !key)
            return c.text("更换地址时请重新输入 API Key", 400);
        const protocol = (data.protocol ?? next.ai.protocol ?? "chat") as Protocol;
        if (!Object.hasOwn(protocols, protocol)) return c.text("不支持的 API 协议", 400);
        const id = model.trim();
        if (protocol === "chat" && id === "gpt-6.1-terra")
            return c.text("GPT-6.1 Terra 的工具调用需要 Responses API", 400);
        const levels = efforts(protocol, id);
        const effort = data.effort || (levels.length === 1 ? levels[0] : undefined);
        if (effort && !levels.includes(effort)) return c.text("不支持的推理强度", 400);
        const temperature = data.temperature?.trim() ? Number(data.temperature) : undefined;
        if (temperature !== undefined && (!supportsTemperature(protocol, id, effort ?? "") ||
            !Number.isFinite(temperature) || temperature < 0 || temperature > 2))
            return c.text("当前模式不支持该温度值", 400);
        const classificationFormat = data.classificationFormat ?? next.ai.classificationFormat ?? "json";
        if (classificationFormat !== "json" && classificationFormat !== "json_schema")
            return c.text("不支持的分类输出格式", 400);
        next.ai = { url: base, model: id, key: key || next.ai.key, protocol, effort, temperature, classificationFormat };
    } else if (section === "github") {
        if (!token && data.clear !== "yes") return c.text("请填写 GitHub Token", 400);
        next.github = token;
    } else if (section === "push") {
        const subject = data.subject;
        if (
            subject &&
            !/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject) &&
            !/^https:\/\/[^\s]+$/.test(subject)
        )
            return c.text("请填写 mailto 邮箱或 HTTPS 地址", 400);
        next.push.subject = subject || "";
        if (subject && !next.push.keys) next.push.keys = JSON.stringify(generateVAPIDKeys());
    } else if (section === "telegram") {
        if (!/^\d{1,16}:[a-zA-Z0-9_-]{25,128}$/.test(token)) return c.text("请检查 Telegram Token", 400);
        const key = botId(token);
        if (id && (id !== key || !botToken(env, id))) return c.text("Token 与当前 Bot 不匹配", 400);
        if (!id && botToken(env, key)) return c.text("已添加此 Bot，请在其基本信息中更新", 400);
        const me = await new Telegram(token).getMe().catch(() => null);
        if (!me?.username || String(me.id) !== key || !me.is_bot)
            return c.text("Telegram 无法验证此 Bot", 502);
        next.telegram = [...next.telegram.filter((t) => botId(t) !== key), token];
        const current = id ? await profile(env, id) : undefined;
        if (current && current.version !== data.version) return c.text("配置已更新，请刷新后重试", 409);
        telegram = {
            id: key,
            username: me.username,
            name: name || current?.name || me.first_name,
            version: current?.version,
        };
    } else if (section === "discord") {
        const current = next.discord.find((app) => app.id === data.id);
        if (id && !current) return c.text("Discord 无法验证此 Bot 或应用不匹配", 400);
        const credential = token || current?.token;
        if (!credential) return c.text("请输入 Discord Bot Token", 400);
        const app = await application(credential).catch(() => null);
        if (!app || typeof app.id !== "string" || !discordId.test(app.id) ||
            !/^[a-f0-9]{64}$/i.test(app.verify_key) || (id && id !== app.id))
            return c.text("Discord 无法验证此 Bot 或应用不匹配", 502);
        if (next.discord.some((saved) => saved !== current && saved.id === app.id))
            return c.text("已添加此 Discord Bot", 409);
        discordKey = "discord:" + app.id;
        const identity = { key: discordKey, id: app.id, token: credential, name: name || app.name, publicKey: app.verify_key };
        if (current) Object.assign(current, identity);
        else next.discord.push(identity);
    } else if (section === "group") {
        const platform = isDiscordBot(bot) ? "discord" : "telegram";
        if (
            platform === "telegram" &&
            (!botToken(env, bot) || !/^-[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
        )
            return c.text("请填写有效的 Telegram 群 ID", 400);
        if (
            platform === "discord" &&
            (!next.discord.some((app) => app.key === bot && app.token) ||
                id.split(":").length !== 2 ||
                !id.split(":").every((x) => discordId.test(x)))
        )
            return c.text("请检查服务器和频道 ID", 400);
        const owner = platform === "discord" ? bot : platform;
        const group = next.groups.find((g) => groupKey(g) === owner + ":" + id);
        if (data.remove === "yes") {
            if (!group || (platform === "telegram" && !group.bots?.includes(bot))) return c.notFound();
            if (
                platform === "telegram" &&
                (await env.DB.prepare(
                    "SELECT 1 FROM verifications WHERE bot_id=? AND chat_id=? AND status='pending' LIMIT 1",
                )
                    .bind(Number(bot), Number(id))
                    .first())
            )
                return c.text("请先关闭群验证并处理待验证成员", 409);
            group.bots = group.bots?.filter((b) => b !== bot);
            if (!group.bots?.length) {
                const key = libraryKey(group);
                const last = !next.groups.some((g) => g !== group && libraryKey(g) === key);
                if (
                    (await settings(env.DB)).libraries.some(
                        (l) => l.groups !== "all" && (l.groups.includes(groupKey(group)) || (last && l.groups.includes(key))),
                    )
                )
                    return c.text("请先从共享知识库中移除此群组", 409);
                next.groups = next.groups.filter((g) => g !== group);
            }
        } else if (platform === "telegram") {
            if (group?.bots?.includes(bot)) return c.text("已添加该群", 409);
            if (group) group.bots!.push(bot);
            else next.groups.push({ platform, id, bots: [bot], flags: [] });
        } else {
            if (typeof data.flags !== "string" || !/^[01]{4}$/.test(data.flags) || !data.flags.includes("1"))
                return c.text("请至少启用一项功能", 400);
            const flags = data.flags.split("").map((f) => f === "1");
            if (flags[2] && !flags[0]) return c.text("使用 /ask 需要开启斜杠命令", 400);
            if (flags[2]) {
                const conflict = askConflict((await catalog(env, bot)).commands);
                if (conflict) return c.text(conflict, 400);
            }
            if (group) group.flags = flags;
            else next.groups.push({ platform, id, flags, discordBot: bot });
        }
    } else return c.notFound();

    if (!(await saveConfig(env, next, telegram))) return c.text("配置已更新，请刷新后重试", 409);
    return c.json({ id: discordKey ?? telegram?.id });
});
