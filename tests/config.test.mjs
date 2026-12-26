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
    assert.equal((await load()).config.discord.token, legacy.DISCORD_BOT_TOKEN);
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
    const group = { bot: "discord", id: "120000000000000001:123000000000000000" };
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
