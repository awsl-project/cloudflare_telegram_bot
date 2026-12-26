import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runnerImport } from "vite";
import { database, fixture } from "./d1.mjs";

const { module: { admin } } = await runnerImport("./src/admin/routes.ts");
const { module: { answer, sessionPrefix } } = await runnerImport("./src/agent/session.ts");
const { module: { discordPrompt } } = await runnerImport("./src/discord/prompts.ts");
const { module: { settings } } = await runnerImport("./src/settings.ts");
const migration = readFileSync(new URL("../src/migrations/discord-prompt.sql", import.meta.url), "utf8");

const app = "130000000000000001";
const bot = "discord:" + app;
const other = "discord:130000000000000002";
const mail = "110000000000000001";
const awsl = "110000000000000002";
const channel = "120000000000000001";
const sibling = "120000000000000002";
const target = bot + ":" + mail;
const otherServer = bot + ":" + awsl;
const scopes = [target + ":" + channel, target + ":" + sibling, otherServer + ":" + channel, other + ":" + mail + ":" + channel];

async function prepare(t) {
    const DB = database(t);
    const env = fixture({ DB, OPENAI_API_URL: "https://ai.example", OPENAI_API_KEY: "fixture" });
    env.config.discord = [bot, other].map(key => ({ key, id: key.split(":")[1], name: key }));
    env.config.groups = scopes.map(scope => {
        const [platform, owner, guild, id] = scope.split(":");
        return { platform, discordBot: "discord:" + owner, id: guild + ":" + id, flags: [true, true, true, false] };
    });
    await admin.request("/setup", { method: "POST" }, env);
    const library = { id: "mail", name: "Mail docs", repo: "demo/email", branch: "main",
        wiki: "https://docs.example/", docs: "", groups: [target, "telegram:-9"] };
    const saved = { instructions: "Cloudflare Temp Email support", days: 15, libraries: [library] };
    DB.prepare("INSERT OR REPLACE INTO settings VALUES(1,?)").bind(JSON.stringify(saved)).run();
    const put = (guild, instructions, version = "", key = bot) => admin.request("/discord/prompt?bot=" + key,
        { method: "PUT", body: JSON.stringify({ guild, instructions, version }) }, env);
    return { DB, env, saved, put };
}

test("Discord prompt migration is explicit, idempotent and scoped; edits survive settings changes and reset", async (t) => {
    const { DB, env, saved, put } = await prepare(t);
    const migrate = key => DB.prepare(migration).bind(key).run().meta.changes;
    const prompt = index => discordPrompt(DB, scopes[index]);
    const neutral = await prompt(0);
    assert.match(neutral.instructions, /neutral/);
    assert.equal(migrate(otherServer), 0);
    assert.equal(migrate(scopes[0]), 0);
    assert.equal((await put(awsl, "  Awsl only  ")).status, 200);
    assert.equal(migrate(target), 1);
    assert.equal(migrate(target), 0);
    const original = await prompt(0);
    assert.equal(original.instructions, saved.instructions);
    assert.deepEqual(await prompt(1), original);
    assert.equal((await prompt(2)).instructions, "Awsl only");
    assert.deepEqual(await prompt(3), neutral);
    assert.deepEqual(JSON.parse(DB.prepare("SELECT value FROM settings WHERE id=1").first("value")), saved);
    assert.equal((await put(mail, "stale")).status, 409);
    assert.equal((await put(mail, "x".repeat(4001))).status, 400);
    assert.equal((await put(mail, 7)).status, 400);
    assert.equal((await put(mail + ":" + channel, "bad")).status, 400);
    assert.equal((await put(awsl, "wrong bot", "", other)).status, 404);
    assert.equal((await put(mail, "updated", original.version)).status, 200);
    assert.equal((await put(mail, "stale", original.version)).status, 409);
    assert.equal((await admin.request("/settings", { method: "POST", body: JSON.stringify({ days: 9 }) }, env)).status, 200);
    const summary = await (await admin.request("/summary", {}, env)).json();
    assert.equal(summary.settings.instructions, saved.instructions);
    assert.equal(summary.settings.days, 9);
    assert.deepEqual(summary.settings.libraries, saved.libraries);
    assert.equal(summary.discordPrompts[target].instructions, "updated");
    assert.equal(summary.discordPrompts[otherServer].instructions, "Awsl only");
    assert.equal((await put(mail, "  ", summary.discordPrompts[target].version)).status, 200);
    assert.equal(migrate(target), 0);
    assert.equal((await prompt(0)).instructions, neutral.instructions);
    assert.equal((await prompt(2)).instructions, "Awsl only");
    const prefix = p => sessionPrefix(scopes[0], [], true, true, p);
    assert.notEqual(prefix(await prompt(0)), prefix(neutral));
    assert.notEqual(prefix(original), prefix(summary.discordPrompts[target]));
    assert.notEqual(prefix(original), sessionPrefix(scopes[0], saved.libraries, true, true, original));
    assert.equal(new Set(scopes.map(scope => sessionPrefix(scope, [], true, true, neutral))).size, 4);
    assert.equal(sessionPrefix("1:-9", [], false, true), "mention_4f53cda18c2baa0c0354bb5f_");
});

test("actual /ask model input isolates identity, wiki tools and history by bot, guild and channel", async (t) => {
    const { DB, env, saved, put } = await prepare(t);
    DB.prepare(migration).bind(target).run();
    const config = await settings(DB);
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
        const request = new Request(url, init);
        assert.equal(new URL(request.url).hostname, "ai.example");
        calls.push(await request.json());
        const chunk = { choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: "stop" }] };
        return new Response("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n", {
            headers: { "Content-Type": "text/event-stream" },
        });
    });
    for (const [i, scope] of scopes.entries()) {
        DB.prepare("INSERT INTO messages(scope,mid,sender,body,sent) VALUES(?,?,?,?,?)")
            .bind(scope, "d00110000000000000001", "member", "history-" + i, 1).run();
    }
    const ask = async (scope, options = config) => {
        await answer(env, { scope, mid: "d00120000000000000002", topic: null, sender: "member",
            body: "你好，请用一句话介绍你自己", sent: 2, reply: null }, options, true, true);
        return calls.at(-1);
    };
    for (const [i, scope] of scopes.entries()) {
        const request = await ask(scope);
        const body = JSON.stringify(request);
        assert.deepEqual(body.match(/history-\d/g), ["history-" + i]);
        assert.equal(body.includes(saved.instructions), i < 2);
        assert.equal(body.includes("demo/email"), i < 2);
        assert.equal(request.tools?.some(tool => tool.function.name === "search_wiki") ?? false, i < 2);
        if (i >= 2) assert.match(body, /general-purpose assistant/);
    }
    assert.equal((await put(awsl, "Awsl only")).status, 200);
    assert.match(JSON.stringify(await ask(scopes[2])), /Awsl only/);
    assert.doesNotMatch(JSON.stringify(await ask(scopes[0])), /Awsl only/);
    assert.match(JSON.stringify(await ask("1:-9", { ...config, instructions: "Telegram only" })), /Telegram only/);
});
