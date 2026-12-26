import { Telegram } from "telegraf";
import { initialProfile } from "./profiles";
import { webhookPath } from "./utils";
import { Buffer } from "node:buffer";
import { discordId, groupFeatures, type Group } from "../shared/groups";
import { discordApps, migrateDiscord, upgradeDiscord } from "./migrations/discord";
import type { Bindings, Configuration, WorkerEnv } from "./type";

const schema = `CREATE TABLE IF NOT EXISTS console_config (
    id INTEGER PRIMARY KEY CHECK(id=1), revision TEXT NOT NULL, ciphertext TEXT NOT NULL,
    verified INTEGER, checks TEXT)`;
type Row = { revision: string; ciphertext: string; verified: number | null };
const read = (db: D1Database) =>
    db.prepare("SELECT revision,ciphertext,verified FROM console_config WHERE id=1").first<Row>();

export function importConfig(old: Record<string, string | undefined>): Configuration {
    const list = (v?: string | string[]) => [
        ...new Set((Array.isArray(v) ? v : (v || "").split(",")).map((s) => s.trim()).filter(Boolean)),
    ];
    const telegram = list(old.TELEGRAM_BOT_TOKENS);
    const discord = discordApps({
        id: old.DISCORD_APPLICATION_ID || "",
        token: old.DISCORD_BOT_TOKEN || "",
        publicKey: old.DISCORD_PUBLIC_KEY || "",
        name: "Discord",
    });
    const groups: Group[] = [];
    for (const platform of ["telegram", "discord"] as const) {
        const lists = Object.keys(groupFeatures[platform]).map((key) => list(old[key]));
        for (const id of new Set(lists.flat())) {
            if (
                platform === "discord" &&
                (id.split(":").length !== 2 || !id.split(":").every((s) => discordId.test(s)))
            )
                continue;
            groups.push({
                platform,
                id,
                flags: lists.map((l) => l.includes(id)),
                discordBot: platform === "discord" ? discord[0]?.key : undefined,
                bots: platform === "telegram" ? telegram.map((t) => t.split(":")[0]) : undefined,
            });
        }
    }
    return {
        telegram,
        groups,
        host: old.TELEGRAM_WEBHOOK_HOST || "",
        discord,
        ai: {
            url: old.OPENAI_API_URL || "https://api.openai.com",
            model: old.OPENAI_MODEL || "gpt-6-luna",
            ...(!old.OPENAI_MODEL && !old.OPENAI_API_URL ? { protocol: "responses" as const, classificationFormat: "json_schema" as const } : {}),
            key: old.OPENAI_API_KEY || "",
        },
        github: old.GITHUB_TOKEN || "",
        push: { subject: old.VAPID_SUBJECT || "", keys: old.VAPID_KEYS || "" },
    };
}

async function key(env: WorkerEnv) {
    if (!/^[a-f0-9]{64}$/i.test(env.ENCRYPTION_KEY)) throw new Error("Invalid encryption key");
    return crypto.subtle.importKey("raw", Buffer.from(env.ENCRYPTION_KEY, "hex"), "AES-GCM", false, [
        "encrypt",
        "decrypt",
    ]);
}

async function seal(env: WorkerEnv, config: Configuration) {
    const revision = crypto.randomUUID();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: Buffer.from(revision) },
        await key(env),
        Buffer.from(JSON.stringify(config)),
    );
    return [revision, Buffer.concat([iv, new Uint8Array(ciphertext)]).toString("base64")];
}

type Identity = { id: string; name: string; username: string; version?: string };

export async function saveConfig(env: Bindings, next: Configuration, bot?: Identity) {
    const [revision, ciphertext] = await seal(env, next);
    const update = env.DB.prepare(
        `UPDATE console_config SET revision=?,ciphertext=? WHERE id=1 AND revision=?
        AND (? IS NULL OR EXISTS(SELECT 1 FROM bot_profiles WHERE id=? AND json_extract(profile,'$.version')=?))`,
    ).bind(revision, ciphertext, env.revision, bot?.version ?? null, bot?.id ?? null, bot?.version ?? null);
    if (!bot) return (await update.run()).meta.changes === 1;
    const { id, username, name } = bot;
    const profile = { ...initialProfile(env, id), username, name };
    const insert = env.DB.prepare(
        `INSERT INTO bot_profiles(id,profile,catalog)
        SELECT ?,?,? FROM console_config WHERE revision=?
        ON CONFLICT(id) DO UPDATE SET profile=json_set(profile,'$.username',?,'$.name',?,'$.version',?)`,
    ).bind(
        id,
        JSON.stringify(profile),
        JSON.stringify({ version: crypto.randomUUID(), commands: [] }),
        revision,
        username,
        name,
        profile.version,
    );
    const [result] = await env.DB.batch([update, insert]);
    return result.meta.changes === 1;
}

async function initialize(env: WorkerEnv) {
    const config = importConfig(env as unknown as Record<string, string>);
    await env.DB.batch([
        env.DB.prepare(schema),
        env.DB.prepare("INSERT OR IGNORE INTO console_config(id,revision,ciphertext) VALUES(1,?,?)").bind(
            ...(await seal(env, config)),
        ),
    ]);
    return read(env.DB);
}

async function checkTelegram(db: D1Database, config: Configuration, revision: string) {
    let connected = 0;
    let pending = 0;
    for (const token of config.telegram) {
        const bot = new Telegram(token);
        const [me, hook, commands] = await Promise.all([
            bot.getMe(),
            bot.getWebhookInfo(),
            bot.getMyCommands(),
        ]);
        if (
            String(me.id) === token.split(":")[0] &&
            hook.url === "https://" + config.host + webhookPath(token) &&
            commands.length
        )
            connected++;
        pending += hook.pending_update_count;
    }
    await db
        .prepare(
            "UPDATE console_config SET checks=json_set(checks,'$.connected',?,'$.pending',?) WHERE revision=?",
        )
        .bind(connected, pending, revision)
        .run();
}

export async function runtime(env: WorkerEnv, ctx?: Pick<ExecutionContext, "waitUntil">): Promise<Bindings> {
    let row;
    try {
        row = await read(env.DB);
    } catch (e) {
        if (!(e instanceof Error) || !e.message.includes("no such table: console_config")) throw e;
        row = await initialize(env);
    }
    if (!row) throw new Error("Missing configuration");
    const { revision, ciphertext } = row;
    const blob = Buffer.from(ciphertext, "base64");
    const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: blob.subarray(0, 12), additionalData: Buffer.from(revision) },
        await key(env),
        blob.subarray(12),
    );
    const saved = JSON.parse(Buffer.from(plain).toString());
    const migrate = !Array.isArray(saved.discord);
    const config: Configuration = migrate ? upgradeDiscord(saved) : saved;
    if (!row.verified && JSON.stringify(config) !== JSON.stringify(importConfig(env as unknown as Record<string, string>)))
        throw new Error("Configuration migration mismatch");
    if (migrate) {
        const [next, encrypted] = await seal(env, config);
        await migrateDiscord(env.DB, revision, next, encrypted, config.discord[0]?.key);
        return runtime(env, ctx);
    }
    if (!row.verified) {
        const checks = {
            bots: config.telegram.length,
            groups: config.groups.length,
            ai: !!config.ai.key,
            push: !!config.push.keys,
            github: !!config.github,
            discordVersion: 2,
            discord: config.discord.some((app) => !!app.token),
            host: !!config.host,
            model: !!config.ai.model,
        };
        await env.DB.prepare(
            "UPDATE console_config SET verified=unixepoch(),checks=? WHERE revision=? AND verified IS NULL",
        )
            .bind(JSON.stringify(checks), revision)
            .run();
        if (ctx && config.telegram.length && config.host)
            ctx.waitUntil(
                checkTelegram(env.DB, config, revision).catch(() =>
                    console.warn("Telegram migration check failed"),
                ),
            );
    }
    for (const group of config.groups) {
        if (group.platform === "discord" && group.flags.length === 3)
            group.flags = [group.flags[0], group.flags[1], false, false];
    }
    const { DB, AGENT, ADMIN_SECRET, ENCRYPTION_KEY, CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD } =
        env;
    return {
        DB,
        AGENT,
        ADMIN_SECRET,
        ENCRYPTION_KEY,
        CF_ACCESS_TEAM_DOMAIN,
        CF_ACCESS_AUD,
        config,
        revision,
    };
}
