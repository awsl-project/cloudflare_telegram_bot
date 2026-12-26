import { Telegram } from "telegraf";
import {
    effectiveRules,
    features,
    ruleKeys,
    type BotProfile,
    type Overrides,
    type Rules,
    type Settings,
} from "../shared/admin";
import { groups } from "./groups";
import { defaults, importSettings, settings, updateSettings } from "./settings";
import type { Bindings } from "./type";
import { getTelegramTokens } from "./utils";

export const botSchema = `CREATE TABLE IF NOT EXISTS bot_profiles (
    id TEXT PRIMARY KEY, profile TEXT NOT NULL, catalog TEXT NOT NULL)`;

export const botId = (token: string) => token.split(":")[0];
export const botToken = (env: Bindings, id: string) => getTelegramTokens(env).find((t) => botId(t) === id);

const flags = Object.keys(features) as (keyof typeof features)[];
export function telegramGroups(env: Bindings, id: string) {
    return groups(env).filter((g) => g.platform === "telegram" && g.bots?.includes(id));
}

export function initialProfile(env: Bindings, id: string, previous?: Settings): BotProfile {
    const chats = telegramGroups(env, id);
    const config = previous ?? defaults;
    const rules = Object.fromEntries(ruleKeys.map((key) => [key, config[key]])) as Pick<
        Settings,
        (typeof ruleKeys)[number]
    >;
    const switches = Object.fromEntries(
        flags.map((key, i) => [key, !!previous && chats.length > 0 && chats.every((g) => g.flags[i])]),
    ) as Rules["switches"];
    const overrides: BotProfile["groups"] = {};
    if (previous) {
        for (const { id, flags: enabled } of chats) {
            const changes = flags.filter((key, i) => switches[key] !== enabled[i]);
            if (changes.length) overrides[id] = { switches: Object.fromEntries(changes.map((k) => [k, true])) };
        }
    }
    return {
        id,
        name: "Bot " + id,
        version: crypto.randomUUID(),
        rules: { ...rules, switches },
        groups: overrides,
        libraries: previous?.libraries.map((lib) => lib.id!) ?? [],
    };
}

export async function migrateBots(env: Bindings) {
    const db = env.DB;
    await db.prepare(botSchema).run();
    const tokens = getTelegramTokens(env);
    const migrated = await db.prepare("SELECT 1 FROM settings WHERE id=8").first();
    const existing = (await db.prepare("SELECT id FROM bot_profiles").all<{ id: string }>()).results;
    const missing = tokens.filter((t) => !existing.some((row) => row.id === botId(t)));
    if (migrated && !missing.length) return;
    const config = migrated ? undefined : await importSettings(db);
    const tasks: D1PreparedStatement[] = [];
    if (config) {
        for (const lib of config.libraries) lib.id ??= crypto.randomUUID();
        tasks.push(
            db
                .prepare(
                    `INSERT OR REPLACE INTO settings(id,value)
            SELECT 1,? WHERE NOT EXISTS(SELECT 1 FROM settings WHERE id=8)`,
                )
                .bind(JSON.stringify(config)),
        );
    }
    for (const token of missing) {
        const id = botId(token);
        const profile = initialProfile(env, id, config);
        const empty = JSON.stringify({ version: crypto.randomUUID(), commands: [] });
        tasks.push(
            db
                .prepare(
                    `INSERT OR IGNORE INTO bot_profiles(id,profile,catalog)
            VALUES(?,?,coalesce((SELECT value FROM settings WHERE id=2 AND ?=1),?))`,
                )
                .bind(id, JSON.stringify(profile), Number(!migrated), empty),
        );
    }
    tasks.push(
        db
            .prepare("INSERT OR IGNORE INTO settings(id,value) VALUES(8,?)")
            .bind(JSON.stringify({ migrated: Date.now(), bots: tokens.length })),
    );
    await db.batch(tasks);
    console.log("Bot profiles migrated");
}

export async function profile(env: Bindings, id: string): Promise<BotProfile> {
    if (!botToken(env, id)) throw new Error("Unknown bot");
    const read = () =>
        env.DB.prepare("SELECT profile FROM bot_profiles WHERE id=?").bind(id).first<string>("profile");
    let value;
    try {
        value = await read();
    } catch (error) {
        if (!(error instanceof Error) || !error.message.includes("no such table: bot_profiles")) throw error;
    }
    if (!value) {
        await migrateBots(env);
        value = await read();
    }
    if (!value) throw new Error("Missing bot profile");
    return JSON.parse(value);
}

export async function identifyBots(env: Bindings) {
    for (const token of getTelegramTokens(env)) {
        const id = botId(token);
        const current = await profile(env, id);
        if (current.username) continue;
        const me = await new Telegram(token).getMe().catch(() => null);
        if (!me || String(me.id) !== id || !me.username) continue;
        await env.DB.prepare(
            `UPDATE bot_profiles SET profile=json_set(profile,'$.name',CASE WHEN json_extract(profile,'$.name')='Bot '||id THEN ? ELSE json_extract(profile,'$.name') END,'$.username',?) WHERE id=?`,
        )
            .bind(me.first_name, me.username, id)
            .run();
    }
}

export async function scopedSettings(env: Bindings, bot: BotProfile, chat: string): Promise<Settings> {
    const config = await settings(env.DB);
    const { switches, ...rules } = effectiveRules(bot, chat);
    return {
        ...config,
        ...rules,
        libraries: config.libraries.filter((lib) => lib.id && bot.libraries.includes(lib.id)),
    };
}

export function validateRules(input: unknown): Overrides {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid rules");
    const { switches, ...values } = input as Overrides;
    const keys = Object.keys(values) as (typeof ruleKeys)[number][];
    if (keys.some((key) => !ruleKeys.includes(key))) throw new Error("Unknown rule");
    const next = keys.length ? updateSettings(defaults, values) : defaults;
    const result: Overrides = Object.fromEntries(keys.map((key) => [key, next[key]]));
    if (switches !== undefined) {
        if (
            !switches ||
            typeof switches !== "object" ||
            Array.isArray(switches) ||
            Object.entries(switches).some(([key, v]) => !Object.hasOwn(features, key) || typeof v !== "boolean")
        )
            throw new Error("Invalid switch");
        if (Object.keys(switches).length) result.switches = switches;
    }
    return result;
}

export async function resolveScope(env: Bindings, scope: string) {
    const [bot, chat] = scope.split(":");
    const token = botToken(env, bot);
    if (!token || !telegramGroups(env, bot).some((g) => g.id === chat)) return null;
    const owner = await profile(env, bot);
    return { token, bot, chat, owner, ...effectiveRules(owner, chat).switches };
}
