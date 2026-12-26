import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { runnerImport } from "vite";
import { database, fixture } from "./d1.mjs";

const {
    module: { admin },
} = await runnerImport("./src/admin/routes.ts");
const {
    module: { ingest },
} = await runnerImport("./src/discord/messages.ts");
const {
    module: { interactions },
} = await runnerImport("./src/discord/interactions.ts");

const guild = "110000000000000001";
const channel = "120000000000000002";
const pair = guild + ":" + channel;
const app = "130000000000000003";

test("Discord review, aliases, edits and deletion are isolated by guild and channel", async (t) => {
    const DB = database(t);
    const env = fixture({
        DB,
        ADMIN_SECRET: "test",
        CONTEXT_CHAT_IDS: "-2",
        DISCORD_BOT_TOKEN: "test",
        DISCORD_CONTEXT_CHANNELS: pair,
        DISCORD_MODERATION_CHANNELS: pair,
        OPENAI_API_URL: "https://ai.example",
    });
    const request = (path, method = "GET", data) =>
        admin.request("/" + path, { method, body: JSON.stringify(data) }, env);
    await request("setup", "POST");
    const alias = (platform, id, nickname) => request("groups/nickname", "PUT", { platform, id, nickname });
    assert.equal((await alias("telegram", "-2", "茶话会")).status, 200);
    assert.equal((await alias("discord", pair, "测试频道")).status, 200);
    assert.equal((await alias("discord", channel, "错误")).status, 404);
    const message = {
        guild_id: guild,
        channel_id: channel,
        author: { id: "150000000000000005" },
        id: "140000000000000004",
        timestamp: new Date().toISOString(),
        content: "广告",
    };
    const deletions = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
        if (url.startsWith("https://ai.example/")) {
            const content = JSON.stringify({ kind: "ad", confidence: 0.99, reason: "推广", evidence: "广告" });
            return Response.json({ choices: [{ message: { content } }] });
        }
        assert.equal(url, "https://discord.com/api/v10/channels/" + channel + "/messages/" + message.id);
        if (init.method === "GET") return Response.json(message);
        deletions.push(init.method);
        return new Response(null, { status: 204 });
    });
    await ingest(env, "MESSAGE_CREATE", { ...message, guild_id: channel });
    await ingest(env, "MESSAGE_CREATE", { ...message, author: { ...message.author, bot: true } });
    assert.deepEqual(await (await request("list/messages")).json(), []);
    await ingest(env, "MESSAGE_CREATE", message);
    await ingest(env, "MESSAGE_CREATE", message);
    const [row] = await (await request("list/reviews?state=pending&q=测试频道")).json();
    assert.equal(row.nickname, "测试频道");
    assert.equal(row.mid, "d00" + message.id);
    assert.deepEqual(await (await request("list/reviews?group=telegram:-2")).json(), []);
    const detail = await (await request("reviews/" + row.id)).json();
    assert.equal(detail.removal, undefined);
    assert.equal(detail.nickname, row.nickname);
    const remove = (id) => request("reviews/" + id, "POST", { action: "deleted" });
    message.edited_timestamp = new Date(Date.now() + 1000).toISOString();
    assert.equal((await remove(row.id)).status, 409);
    await ingest(env, "MESSAGE_UPDATE", message);
    assert.equal((await remove(row.id)).status, 409);
    assert.deepEqual(deletions, []);
    const next = await (await request("list/reviews?state=pending")).json();
    assert.equal(next.length, 1);
    assert.equal((await remove(next[0].id)).status, 200);
    assert.deepEqual(deletions, ["DELETE"]);
    assert.equal((await remove(next[0].id)).status, 409);
    await alias("discord", pair, "");
    assert.deepEqual(JSON.parse(DB.prepare("SELECT value FROM settings WHERE id=3").first("value")), {
        "telegram:-2": "茶话会",
    });
});

test("Discord HTTP interactions require a fresh signature, matching app and enabled channel", async (t) => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const env = fixture({
        DISCORD_PUBLIC_KEY: publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("hex"),
        DISCORD_CHANNELS: pair,
        DISCORD_APPLICATION_ID: app,
    });
    const work = [];
    const request = (data, age = 0, bad = false) => {
        const body = JSON.stringify({ application_id: app, ...data });
        const timestamp = String(Math.floor(Date.now() / 1000) - age);
        const signature = sign(null, Buffer.from(timestamp + body), privateKey).toString("hex");
        return interactions.request(
            "/webhook/discord",
            {
                method: "POST",
                body,
                headers: {
                    "x-signature-timestamp": timestamp,
                    "x-signature-ed25519": bad ? "00".repeat(64) : signature,
                },
            },
            env,
            { waitUntil: (job) => work.push(job) },
        );
    };
    assert.equal((await request({ type: 1 }, 0, true)).status, 401);
    assert.equal((await request({ type: 1 }, 601)).status, 401);
    assert.equal((await request({ type: 1, application_id: guild })).status, 401);
    assert.deepEqual(await (await request({ type: 1 })).json(), { type: 1 });
    const command = { type: 2, token: "test", guild_id: guild, data: { type: 1, name: "ping" } };
    assert.equal((await (await request(command)).json()).data.flags, 64);
    const denied = async (locale,guild_locale) => (await (await request({...command,locale,guild_locale})).json()).data.content;
    assert.match(await denied("en-US","zh-CN"), /unavailable/);
    assert.match(await denied(undefined,"zh-CN"), /频道/);
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({}));
    assert.equal((await (await request({ ...command, channel_id: channel })).json()).type, 5);
    await Promise.all(work);
    assert.equal(fetch.mock.callCount(), 1);
    assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body), {
        content: "pong",
        allowed_mentions: { parse: [] },
    });
});

test("Discord uses the enabled D1 commands and acknowledges before calling a webhook", async (t) => {
    const {
        module: { syncDiscord, respond },
    } = await runnerImport("./src/discord/commands.ts");
    const env = fixture({
        DB: database(t),
        DISCORD_APPLICATION_ID: app,
        DISCORD_BOT_TOKEN: "test",
        DISCORD_CHANNELS: pair + "," + guild + ":123456789012345678",
    });
    await admin.request("/setup", { method: "POST" }, env);
    const command = {
        command: "weather",
        description: "天气",
        url: "https://example.com/weather",
        reply: "text",
        method: "GET",
        passArgs: true,
        enabled: true,
    };
    env.DB.prepare("INSERT INTO settings VALUES(2,?)")
        .bind(
            JSON.stringify({
                version: "1",
                commands: [command, { ...command, command: "disabled", enabled: false }],
            }),
        )
        .run();
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
        calls.push({ url: String(url), method: init.method, data: init.body && JSON.parse(init.body) });
        return new Response("weather report");
    });
    assert.equal(await syncDiscord(env), true);
    assert.equal(calls.length, 1);
    assert.deepEqual(
        calls[0].data.map((c) => c.name),
        ["ping", "weather"],
    );
    const event = {
        type: 2,
        application_id: app,
        id: "150000000000000001",
        token: "demo",
        guild_id: guild,
        channel_id: channel,
        data: { type: 1, name: "weather", options: [{ name: "args", value: "Paris" }] },
    };
    await respond(env, event, true);
    assert.equal(calls[1].data.type, 5);
    assert.equal(calls[2].url, "https://example.com/weather?args=Paris");
    assert.equal(calls[3].data.content, "weather report");
    await respond(env, { ...event, channel_id: guild }, true);
    assert.equal(calls.length, 5);
    assert.equal(calls[4].data.data.flags, 64);
});
