import assert from "node:assert/strict";
import test from "node:test";
import { Telegram } from "telegraf";
import { runnerImport } from "vite";
import { database } from "./d1.mjs";
const {
    module: { runtime, saveConfig },
} = await runnerImport("./src/config.ts");
const {
    module: { admin },
} = await runnerImport("./src/admin/routes.ts");
const {
    module: { resolveScope },
} = await runnerImport("./src/profiles.ts");

async function workspace(t) {
    const DB = database(t);
    const base = { DB, ENCRYPTION_KEY: "bc".repeat(32), ADMIN_SECRET: "admin" };
    const legacy = {
        ...base,
        TELEGRAM_BOT_TOKENS: "10:old-token,20:second-token",
        CONTEXT_CHAT_IDS: "-22",
        MODERATION_CHAT_IDS: "-23",
        DISCORD_APPLICATION_ID: "120000000000000000",
        DISCORD_BOT_TOKEN: "discord-token",
        DISCORD_CHANNELS: "120000000000000001:123000000000000000",
        VAPID_KEYS: "keys-private",
        VAPID_SUBJECT: "mailto:test@example.org",
        OPENAI_API_KEY: "private-ai",
        OPENAI_MODEL: "legacy-model",
        OPENAI_API_URL: "https://example.org",
        GITHUB_TOKEN: "gh-secret",
        TELEGRAM_WEBHOOK_HOST: "console.example.org",
    };
    const first = await runtime(legacy);
    await admin.request("/setup", { method: "POST" }, first);
    const load = () => runtime(base);
    const summary = async () => (await admin.request("/summary", {}, await load())).json();
    const put = async (path, data, env) =>
        admin.request("/" + path, { method: "PUT", body: JSON.stringify(data) }, env || (await load()));
    return { DB, base, legacy, first, load, summary, put };
}

test("workspace distinguishes first setup, pending migrations and an up-to-date database", async (t) => {
    const DB = database(t);
    const env = await runtime({ DB, ENCRYPTION_KEY: "ab".repeat(32), ADMIN_SECRET: "admin" });
    const summary = async () => (await admin.request("/summary", {}, env)).json();
    const setup = async () => assert.equal((await admin.request("/setup", { method: "POST" }, env)).status, 200);
    assert.equal((await summary()).database, "empty");
    await setup();
    assert.equal((await summary()).database, "ready");
    DB.prepare("INSERT INTO messages(scope,mid,body) VALUES('1:-2',1,'sample')").run();
    DB.prepare("ALTER TABLE reviews DROP COLUMN rescored_kind").run();
    assert.equal((await summary()).database, "migration");
    await setup();
    DB.prepare("DROP TABLE subscriptions").run();
    assert.equal((await summary()).database, "migration");
    await setup();
    await setup();
    assert.equal((await summary()).ready, true);
    assert.equal(DB.prepare("SELECT body FROM messages").first("body"), "sample");
});

test("legacy Discord moderation never enables AI or member management", async (t) => {
    const { first, load } = await workspace(t);
    const group = first.config.groups.find((g) => g.platform === "discord");
    group.flags = [true, true, true];
    assert.equal(await saveConfig(first, first.config), true);
    const saved = (await load()).config.groups.find((g) => g.platform === "discord");
    assert.deepEqual(saved.flags, [true, true, false, false]);
});

test("encrypted migration imports once, fails closed and does not return keys", async (t) => {
    const { DB, base, legacy, first, summary, put, load } = await workspace(t);
    const raw = () => DB.prepare("SELECT * FROM console_config").first();
    const before = raw();
    assert.ok(before.verified);
    const s = await summary();
    for (const key of [
        "old-token",
        "second-token",
        "private-ai",
        "gh-secret",
        "keys-private",
        "discord-token",
        base.ENCRYPTION_KEY,
    ])
        assert.ok(!JSON.stringify([s, before]).includes(key));
    assert.equal(s.model, "legacy-model");
    assert.equal(s.services.github, true);
    assert.equal((await load()).config.host, "console.example.org");
    assert.equal((await load()).config.discord[0].token, legacy.DISCORD_BOT_TOKEN);
    assert.equal((await load()).config.push.keys, legacy.VAPID_KEYS);
    const ai = { revision: first.revision, url: "https://other.example.org", model: "updated" };
    assert.equal((await put("config/ai", ai)).status, 400);
    assert.equal((await put("config/ai", { ...ai, url: s.services.url })).status, 200);
    assert.equal((await put("config/ai", { ...ai, key: "bad" }, first)).status, 409);
    assert.equal((await runtime(legacy)).config.ai.model, "updated");
    assert.equal((await load()).config.ai.key, "private-ai");
    assert.notEqual(raw().ciphertext, before.ciphertext);
    await assert.rejects(runtime({ ...legacy, ENCRYPTION_KEY: "cc".repeat(32) }));
    DB.prepare("UPDATE console_config SET revision='tampered'").run();
    await assert.rejects(runtime(legacy));
    DB.prepare("DELETE FROM console_config").run();
    await assert.rejects(runtime(legacy), /Missing configuration/);
});

test("scope changes and rotated tokens stay on their bot and preserve saved names and menus", async (t) => {
    const { summary, put, load } = await workspace(t);
    const save = async (section, data) =>
        put("config/" + section, { revision: (await load()).revision, ...data });
    const group = { bot: "10", id: "-23" };
    assert.equal((await save("group", { ...group, remove: "yes" })).status, 200);
    assert.equal(await resolveScope(await load(), "10:-23"), null);
    assert.ok((await resolveScope(await load(), "20:-23")).moderate);
    assert.equal((await save("group", { bot: "10", id: "-25" })).status, 200);
    assert.ok(await resolveScope(await load(), "10:-25"));
    assert.equal(await resolveScope(await load(), "20:-25"), null);
    const me = t.mock.method(Telegram.prototype, "getMe", async function () {
        return { id: Number(this.token.split(":")[0]), username: "demo", first_name: "Demo", is_bot: true };
    });
    const token = "30:" + "t".repeat(35);
    assert.equal((await save("telegram", { token })).status, 200);
    const bot = (await summary()).bots.find((b) => b.id === "30");
    assert.equal(bot.name, "Demo");
    assert.equal(await resolveScope(await load(), "30:-22"), null);
    assert.equal((await put("bots/30", { version: bot.version, name: "Custom" })).status, 200);
    assert.equal((await save("telegram", { token, id: "10" })).status, 400);
    assert.equal(
        (await save("telegram", { id: "30", token: token + "x", version: bot.version })).status,
        409,
    );
    const version = (await summary()).bots.find((b) => b.id === "30").version;
    assert.equal((await save("telegram", { id: "30", token: token + "a", version })).status, 200);
    assert.equal(me.mock.callCount(), 3);
    assert.equal((await summary()).bots.find((b) => b.id === "30").name, "Custom");
    assert.ok(!JSON.stringify(await summary()).includes(token));
});

test("Discord channel capabilities, GitHub removal and push settings persist with no environment fallback", async (t) => {
    const { load, put, legacy } = await workspace(t);
    const save = async (section, data) =>
        put("config/" + section, { revision: (await load()).revision, ...data });
    const group = { bot: "discord:" + legacy.DISCORD_APPLICATION_ID, id: "120000000000000001:123000000000000000" };
    assert.equal((await save("group", { ...group, flags: "1010" })).status, 200);
    assert.deepEqual((await load()).config.groups.find((g) => g.id === group.id).flags, [true, false, true, false]);
    assert.equal((await save("group", { ...group, remove: "yes" })).status, 200);
    assert.equal((await save("github", { clear: "yes" })).status, 200);
    assert.equal((await save("push", { subject: "" })).status, 200);
    const { config } = await runtime(legacy);
    assert.equal(config.github, "");
    assert.equal(config.push.subject, "");
    assert.equal(config.push.keys, legacy.VAPID_KEYS);
    assert.ok(!config.groups.some((g) => g.platform === "discord"));
});

test("AI protocol and optional settings are validated and saved without exposing the key", async (t) => {
    const { put, summary, load } = await workspace(t);
    const { services } = await summary();
    assert.equal(services.protocol, "chat");
    const base = { url: services.url, revision: services.revision, model: "gpt-6-luna" };
    const update = (options) => put("config/ai", { ...base, ...options });
    for (const invalid of [
        { classificationFormat: "xml" }, { protocol: "unknown" }, { protocol: "messages", temperature: "0.3" },
        { protocol: "messages", effort: "none" }, { protocol: "chat", effort: "high" },
        { protocol: "chat", model: "gpt-6.1-terra" }, { protocol: "responses", temperature: "NaN" },
        { protocol: "responses", effort: "none", temperature: "2.1" },
        { protocol: "responses", effort: "low", temperature: "0" },
    ]) assert.equal((await update(invalid)).status, 400);
    assert.equal((await update({ protocol: "responses", effort: "none", temperature: "0", classificationFormat: "json_schema" })).status, 200);
    const next = (await summary()).services;
    assert.equal(next.classificationFormat, "json_schema");
    assert.equal(next.temperature, 0);
    assert.equal(next.effort, "none");
    assert.equal(next.protocol, "responses");
    assert.equal((await update({ protocol: "messages", model: "claude-sonnet-4-6", revision: next.revision })).status, 200);
    const { config: { ai } } = await load();
    assert.equal(ai.key, "private-ai");
    assert.equal(ai.protocol, "messages");
    assert.equal(ai.temperature, undefined);
    assert.equal(ai.effort, undefined);
});

test("legacy Discord app keeps its identity while more bots share a channel independently", async (t) => {
    const { load, put, summary, legacy } = await workspace(t);
    const old = (await load()).config.discord[0];
    const save = async (section, values) => put("config/" + section, { revision: (await load()).revision, ...values });
    let id = "130000000000000004";
    t.mock.method(globalThis, "fetch", async () => Response.json({ id, name: "Demo", verify_key: "ab".repeat(32) }));
    for (const next of ["130000000000000004", "130000000000000005"]) {
        id = next;
        const added = await save("discord", { token: "fixture" });
        assert.equal(added.status, 200);
        assert.equal((await added.json()).id, "discord:" + id);
    }
    assert.equal((await save("discord", { token: "fixture" })).status, 409);
    assert.equal((await save("discord", { id: old.id, token: "fixture" })).status, 502);
    assert.equal((await save("discord", { id, name: "Third" })).status, 200);
    const { services, bots } = await summary();
    assert.equal(bots.length, 2);
    assert.deepEqual(services.discordBots.map((b) => b.name), [old.name, "Demo", "Third"]);
    assert.equal(services.discordBots[0].key, "discord:" + old.id);
    for (const b of services.discordBots) assert.deepEqual(Object.keys(b).sort(), ["id", "key", "name"]);
    const channel = { bot: "discord:" + id, id: legacy.DISCORD_CHANNELS };
    assert.equal((await save("group", { ...channel, flags: "1110" })).status, 200);
    assert.equal((await put("groups/nickname", { ...channel, platform: "discord", nickname: "Third only" })).status, 200);
    const matching = async () => (await summary()).groups.filter((g) => g.id === channel.id);
    const [primary, third] = await matching();
    assert.equal(primary.nickname, undefined);
    assert.equal(third.nickname, "Third only");
    assert.equal(primary.flags[2], false);
    assert.equal(third.flags[2], true);
    assert.equal((await save("group", { ...channel, remove: "yes" })).status, 200);
    assert.deepEqual(await matching(), [primary]);
});

test("Discord migration is atomic and scopes old D1 data exactly once across concurrent starts", async (t) => {
    const { DB, first, legacy, load } = await workspace(t);
    const pair = legacy.DISCORD_CHANNELS;
    const bot = "discord:" + legacy.DISCORD_APPLICATION_ID;
    const old = "discord:" + pair;
    const scope = bot + ":" + pair;
    const { key, ...app } = first.config.discord[0];
    const groups = first.config.groups.map(({ discordBot, ...g }) => g);
    assert.ok(await saveConfig(first, { ...first.config, groups, discord: app }));
    DB.prepare("DROP TABLE discord_commands").run();
    const put = (id, value) => DB.prepare("INSERT OR REPLACE INTO settings VALUES(?,?)").bind(id, JSON.stringify(value)).run();
    const get = (id) => JSON.parse(DB.prepare("SELECT value FROM settings WHERE id=?").bind(id).first("value"));
    put(1, { libraries: [{ groups: [old, "telegram:-22"] }, { groups: "all" }], instructions: old });
    put(2, { version: "original", commands: [] });
    put(3, { [old]: "Channel", "telegram:-22": "Chat" });
    put(4, { [old]: "Title" });
    put(9, { [pair]: "d00140000000000000001" });
    DB.prepare("INSERT INTO messages(scope,mid) VALUES (?,1),('10:-22',1)").bind(old).run();
    DB.prepare("INSERT INTO audit_events(scope,sender,event,detail,occurred) VALUES (?,'u','kick','{}',1)").bind(old).run();
    DB.prepare("INSERT INTO member_profiles VALUES (?,'u','{}',1)").bind(old).run();
    DB.prepare("INSERT INTO reviews(id,scope,mid) VALUES('r',?,1)").bind(old).run();
    const revision = () => DB.prepare("SELECT revision FROM console_config").first("revision");
    const before = revision();
    DB.prepare("CREATE TRIGGER fail BEFORE UPDATE ON member_profiles BEGIN SELECT raise(ABORT,'injected'); END").run();
    await assert.rejects(load, /injected/);
    assert.equal(revision(), before);
    assert.equal(DB.prepare("SELECT count(*) AS n FROM messages WHERE scope=?").bind(old).first("n"), 1);
    DB.prepare("DROP TRIGGER fail").run();
    const [a, b] = await Promise.all([load(), load()]);
    assert.equal(a.revision, b.revision);
    assert.notEqual(a.revision, before);
    assert.equal((await load()).revision, a.revision);
    assert.equal(a.config.discord[0].key, bot);
    assert.equal(a.config.groups.find((g) => g.id === pair).discordBot, bot);
    for (const table of ["messages", "reviews", "member_profiles", "audit_events"])
        assert.equal(DB.prepare(`SELECT count(*) AS n FROM ${table} WHERE scope=?`).bind(scope).first("n"), 1);
    assert.equal(DB.prepare("SELECT count(*) AS n FROM messages WHERE scope='10:-22'").first("n"), 1);
    assert.deepEqual(get(1), { libraries: [{ groups: [scope, "telegram:-22"] }, { groups: "all" }], instructions: old });
    assert.deepEqual(get(3), { [scope]: "Channel", "telegram:-22": "Chat" });
    assert.deepEqual(get(4), { [scope]: "Title" });
    assert.deepEqual(get(9), { [scope]: "d00140000000000000001" });
    assert.equal(DB.prepare("SELECT json_extract(catalog,'$.version') AS v FROM discord_commands WHERE id=?")
        .bind(bot).first("v"), "original");
});

test("selecting a Discord server enables only permitted text channels for the chosen bot", async (t) => {
    const { first, legacy, put, load, summary } = await workspace(t);
    const [server, channel] = legacy.DISCORD_CHANNELS.split(":");
    const bot = "discord:" + legacy.DISCORD_APPLICATION_ID;
    const other = "120000000000000006";
    const role = "120000000000000007";
    const path = "discord/servers?bot=" + bot;
    const overwrite = (id, deny, allow = 0, type = 0) => ({ id, deny: String(deny), allow: String(allow), type });
    const text = { type: 0, guild_id: server, name: "general", id: channel };
    const channels = [
        text,
        { ...text, id: "123000000000000001", type: 2 },
        { ...text, id: "123000000000000002", permission_overwrites: [overwrite(server, 1024)] },
        { ...text, id: "123000000000000003", permission_overwrites: [overwrite(role, 2048)] },
        { ...text, id: "123000000000000004", type: 5, permission_overwrites: [overwrite(server, 65536)] },
        { ...text, id: "123000000000000005", permission_overwrites: [overwrite(server, 1024), overwrite(role, 0, 1024)] },
        { ...text, id: "123000000000000006", permission_overwrites: [overwrite(legacy.DISCORD_APPLICATION_ID, 1024, 0, 1)] },
    ];
    t.mock.method(globalThis, "fetch", async (url) => {
        const path = new URL(url).pathname;
        if (path.endsWith("/users/@me/guilds"))
            return Response.json([{ id: server, name: "Example", permissions: String(1024 | 2048 | 65536) }]);
        if (path.endsWith("/members/" + legacy.DISCORD_APPLICATION_ID))
            return Response.json({ user: { id: legacy.DISCORD_APPLICATION_ID }, roles: [role] });
        if (path.endsWith("/channels")) return Response.json(channels);
        throw new Error("Unexpected request");
    });
    assert.deepEqual(await (await admin.request("/" + path, {}, first)).json(), [{ id: server, name: "Example" }]);
    const revision = first.revision;
    assert.equal((await put(path, { id: other, revision })).status, 400);
    assert.equal((await put("discord/servers?bot=discord:" + other, { id: server, revision })).status, 404);
    assert.deepEqual(await (await put(path, { id: server, revision })).json(), { count: 3, history: 2 });
    assert.equal((await put(path, { id: server, revision })).status, 409);
    assert.equal((await put(path, { id: server, revision: (await load()).revision })).status, 200);
    const result = (await summary()).groups.filter((g) => g.platform === "discord");
    assert.equal(result.length, 3);
    assert.ok(result.every((g) => g.discordBot === bot && g.serverName === "Example" && !g.flags[3]));
    assert.deepEqual(result.map((g) => g.id.split(":")[1].slice(-1)), ["0", "4", "5"]);
    assert.deepEqual(result[1].flags, [true, false, true, false]);
});

test("libraries can be unassigned or granted to a Telegram group and a Discord server without crossing bots", async (t) => {
    const { load, legacy, summary, put } = await workspace(t);
    const { module: { librariesFor } } = await runnerImport("./src/agent/wiki.ts");
    const [server, channel] = legacy.DISCORD_CHANNELS.split(":");
    const bot = "discord:" + legacy.DISCORD_APPLICATION_ID;
    const target = bot + ":" + server;
    const save = async (lib) => admin.request("/settings", { method: "POST", body: JSON.stringify({ libraries: [lib] }) }, await load());
    const lib = { name: "Docs", repo: "demo/docs", docs: "", wiki: "", branch: "main", groups: [] };
    assert.equal((await save(lib)).status, 200);
    const before = (await summary()).settings;
    assert.equal(librariesFor(before, target + ":" + channel).length, 0);
    const grant = (groups) => save({ ...before.libraries[0], groups });
    assert.equal((await grant([target + ":" + channel])).status, 400);
    assert.equal((await grant([target, "telegram:-22"])).status, 200);
    const active = (await summary()).settings;
    const other = "123000000000000088";
    for (const scope of [target + ":" + channel, target + ":" + other, "10:-22"])
        assert.equal(librariesFor(active, scope).length, 1);
    for (const scope of ["discord:" + other + ":" + server + ":" + channel, bot + ":" + other + ":" + channel, "10:-23"])
        assert.equal(librariesFor(active, scope).length, 0);
    const change = async (id, patch) => put("config/group", { bot, id, revision: (await load()).revision, ...patch });
    assert.equal((await change(server + ":" + other, { flags: "1010" })).status, 200);
    assert.equal((await change(legacy.DISCORD_CHANNELS, { remove: "yes" })).status, 200);
    assert.equal((await change(server + ":" + other, { remove: "yes" })).status, 409);
});

test("one-time Discord migration includes permitted locked channels without turning on private history", async t => {
    const { module: { migrateGlobal } } = await runnerImport("./src/migrations/discord-global.ts");
    const { DB, load, legacy } = await workspace(t);
    const env = await load();
    const app = env.config.discord[0];
    const [server, channel] = legacy.DISCORD_CHANNELS.split(":");
    const menu = await (await admin.request("/commands?bot=" + app.key, {}, env)).json();
    const job = { bot: app.key, guilds: [server], revision: env.revision, version: menu.version, state: "pending", expires: Date.now()/1000+600 };
    DB.prepare("INSERT INTO settings VALUES(11,?)").bind(JSON.stringify(job)).run();
    const registered = new Map();
    const api = t.mock.method(globalThis, "fetch", async (url, init) => {
        const path = new URL(url).pathname;
        if (path.endsWith("/users/@me/guilds")) return Response.json([{ id: server, name: "Test", permissions: "68608" }]);
        if (path.endsWith("/members/" + app.id)) return Response.json({ user: { id: app.id }, roles: [] });
        if (path.endsWith("/channels")) return Response.json([
            { type: 0, id: channel, name: "general" },
            { type: 0, id: "123000000000000002", name: "private", permission_overwrites: [
                { id: server, deny: "1024", allow: "0", type: 0 },
                { id: app.id, allow: "1024", deny: "0", type: 1 },
            ] },
        ]);
        if (init.method === "PUT") registered.set(path, JSON.parse(init.body).map(c => ({ ...c, type: 1 })));
        return Response.json(registered.get(path));
    });
    await migrateGlobal(env);
    const result = JSON.parse(DB.prepare("SELECT value FROM settings WHERE id=11").first("value"));
    assert.equal(result.state, "verified");
    assert.equal(result.results[0].enabled, 1);
    const after = (await load()).config;
    assert.deepEqual(after.groups.find(g => g.title === "private").flags, [true,false,true,false]);
    assert.deepEqual(after.groups.filter(g => g.platform === "telegram"),env.config.groups.filter(g => g.platform === "telegram"));
    const count = api.mock.callCount();
    await migrateGlobal(env);
    assert.equal(api.mock.callCount(), count);
});
