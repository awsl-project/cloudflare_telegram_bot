import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { runnerImport } from "vite";
import { database, fixture } from "./d1.mjs";

const {
    module: { admin },
} = await runnerImport("./src/admin/routes.ts");
const {
    module: { syncDiscordMessages },
} = await runnerImport("./src/discord/messages.ts");
const {
    module: { interactions },
} = await runnerImport("./src/discord/interactions.ts");

const guild = "110000000000000001";
const channel = "120000000000000002";
const pair = guild + ":" + channel;
const app = "130000000000000003";

const bot = "discord:" + app;
const other = "130000000000000004";
const otherKey = "discord:" + other;

test("Discord history is incremental, isolated, masked and never produces reviews", async (t) => {
    const DB = database(t);
    const env = fixture({ DB, DISCORD_BOT_TOKEN: "test", DISCORD_APPLICATION_ID: app, DISCORD_CONTEXT_CHANNELS: pair });
    await admin.request("/setup", { method: "POST" }, env);
    const message = (id) => ({
        id: String(140000000000000000n + BigInt(id)), channel_id: channel,
        author: { id: "150000000000000005", username: "sample" },
        timestamp: new Date().toISOString(), content: "hello someone@example.org",
    });
    const pages = [
        [{ ...message(3), webhook_id: app }, { ...message(2), author: { bot: true } }, message(1)],
        Array.from({ length: 100 }, (_, i) => message(103 - i)),
        [message(104), message(103)],
        [],
    ];
    const cursors = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
        assert.equal(init.headers.Authorization, "Bot test");
        const endpoint = new URL(url);
        assert.equal(endpoint.pathname, "/api/v10/channels/" + channel + "/messages");
        cursors.push(endpoint.searchParams.get("after"));
        return Response.json(pages.shift());
    });
    await syncDiscordMessages(env);
    await syncDiscordMessages(env);
    await syncDiscordMessages(env);
    assert.deepEqual(cursors, [null, message(3).id, message(103).id, message(104).id]);
    assert.equal(DB.prepare("SELECT count(*) AS n FROM messages").first("n"), 102);
    const [row] = await (await admin.request("/list/messages", {}, env)).json();
    assert.equal(row.mid, "d00" + message(104).id);
    assert.equal(row.body, "hello [email]");
    assert.equal(row.actor.username, "sample");
    assert.deepEqual(await (await admin.request("/list/reviews", {}, env)).json(), []);
    env.config.groups[0].flags[1] = false;
    await syncDiscordMessages(env);
    assert.equal(cursors.length, 4);
});

test("Discord manual actions are restricted to enabled channels and explicit targets", async (t) => {
    const DB = database(t);
    const env = fixture({ DB, DISCORD_BOT_TOKEN: "test", DISCORD_APPLICATION_ID: app, DISCORD_CHANNELS: pair });
    await admin.request("/setup", { method: "POST" }, env);
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
        calls.push([init.method, new URL(url).pathname]);
        return new Response(null, { status: 204 });
    });
    const target = "150000000000000005";
    const act = (action, id = pair, value = target) => admin.request("/discord/manage?bot=" + bot, {
        method: "POST", body: JSON.stringify({ id, action, target: value }),
    }, env);
    assert.equal((await act("delete")).status, 403);
    env.config.groups[0].flags[3] = true;
    assert.equal((await act("ban", pair, app)).status, 400);
    assert.equal((await act("kick", pair, "bad")).status, 400);
    assert.equal((await act("delete", guild + ":" + target)).status, 403);
    for (const action of ["delete", "kick", "ban"]) assert.equal((await act(action)).status, 200);
    assert.deepEqual(calls, [
        ["DELETE", `/api/v10/channels/${channel}/messages/${target}`],
        ["DELETE", `/api/v10/guilds/${guild}/members/${target}`],
        ["PUT", `/api/v10/guilds/${guild}/bans/${target}`],
    ]);
});

test("Discord HTTP interactions require a fresh signature, matching app and enabled channel or bot DM", async (t) => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const env = fixture({
        DISCORD_PUBLIC_KEY: publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("hex"),
        DISCORD_CHANNELS: pair,
        DISCORD_APPLICATION_ID: app,
    });
    const work = [];
    const request = (data, age = 0, bad = false, signer = privateKey) => {
        const body = JSON.stringify({ application_id: app, ...data });
        const timestamp = String(Math.floor(Date.now() / 1000) - age);
        const signature = sign(null, Buffer.from(timestamp + body), signer).toString("hex");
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
    const second = generateKeyPairSync("ed25519");
    env.config.discord.push({
        id: other, key: otherKey,
        publicKey: second.publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("hex"),
    });
    const ping = { type: 1, application_id: other };
    assert.equal((await request(ping)).status, 401);
    assert.equal((await request(ping, 0, false, second.privateKey)).status, 200);
    const command = { type: 2, token: "test", guild_id: guild, data: { type: 1, name: "ping" } };
    const unauthorized = { ...command, application_id: other, channel_id: channel };
    assert.equal((await (await request(unauthorized, 0, false, second.privateKey)).json()).type, 4);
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
    const dm = { ...command, guild_id: undefined, channel_id: channel, context: 1 };
    for (const invalid of [{ context: 2 }, { context: undefined }, { context: 0 }, { guild_id: guild },
        { data: { type: 1, name: "ask" } }, { data: { type: 2, name: "ping" } }]) {
        assert.equal((await (await request({ ...dm, ...invalid })).json()).type, 4);
    }
    assert.equal((await request(dm, 0, true)).status, 401);
    assert.equal((await (await request(dm)).json()).type, 5);
    await Promise.all(work);
    assert.equal(fetch.mock.callCount(), 2);
    assert.equal(JSON.parse(fetch.mock.calls[1].arguments[1].body).content, "pong");
});

test("Discord syncs enabled D1 commands and edits the deferred response via REST", async (t) => {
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
    env.DB.prepare("INSERT INTO discord_commands VALUES(?,?)")
        .bind(bot,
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
    assert.equal(await syncDiscord(env, bot), true);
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
    await respond(env, event);
    assert.equal(calls[1].url, "https://example.com/weather?args=Paris");
    assert.equal(calls[2].url, `https://discord.com/api/v10/webhooks/${app}/demo/messages/@original`);
    assert.equal(calls[2].data.content, "weather report");
    await respond(env, { ...event, guild_id: undefined, context: 1 });
    assert.equal(calls[3].url, "https://example.com/weather?args=Paris");
    assert.equal(calls[4].data.content, "weather report");
});

test("Discord /ask routes by server and channel and only uses assigned libraries", async (t) => {
    const { module: { syncDiscord, respond } } = await runnerImport("./src/discord/commands.ts");
    const DB = database(t);
    const env = fixture({ DB, DISCORD_APPLICATION_ID: app, DISCORD_BOT_TOKEN: "test",
        DISCORD_CHANNELS: pair, DISCORD_ASK_CHANNELS: pair, OPENAI_API_URL: "https://ai.example", OPENAI_API_KEY: "test" });
    await admin.request("/setup", { method: "POST" }, env);
    const { module: { answer } } = await runnerImport("./src/agent/session.ts");
    const { module: { settings } } = await runnerImport("./src/settings.ts");
    const sessions = [];
    env.AGENT = {
        getByName(name) {
            return { async ask(message) {
                sessions.push(name);
                assert.equal(name, message.scope + ":topic:0");
                assert.equal(message.mid, "d00150000000000000001");
                return answer(env, message, await settings(DB), true, false);
            } };
        },
    };
    const libraries = [
        { name: "allowed-docs", repo: "demo/visible", groups: [bot + ":" + pair] },
        { name: "secret-other", repo: "demo/private", groups: ["telegram:-2"] },
    ];
    DB.prepare("INSERT OR REPLACE INTO settings(id,value) VALUES(1,?)").bind(JSON.stringify({ libraries })).run();
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
        const req = new Request(url, init);
        const body = await req.json();
        calls.push(body);
        if (req.url.startsWith("https://ai.example/")) {
            const chunk = { choices: [{ index: 0, delta: { role: "assistant", content: "Hello" }, finish_reason: "stop" }] };
            return new Response("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n", {
                headers: { "Content-Type": "text/event-stream" },
            });
        }
        return Response.json({});
    });
    assert.equal(await syncDiscord(env, bot), true);
    const event = { type: 2, id: "150000000000000001", application_id: app, token: "demo", guild_id: guild, channel_id: channel,
        data: { type: 1, name: "ask", options: [{ name: "question", value: "Hello?" }] } };
    await respond(env, event);
    assert.equal(calls[0].at(-1).name, "ask");
    assert.match(JSON.stringify(calls[1]), /allowed-docs/);
    assert.doesNotMatch(JSON.stringify(calls[1]), /secret-other/);
    assert.equal(calls[1].tools?.some((tool) => tool.function.name === "search_messages") ?? false, false);
    assert.equal(calls.at(-1).content, "Hello");
    for (const [guild_id, channel_id] of [[guild, channel], [guild, app], [app, channel]]) {
        if (guild_id !== guild || channel_id !== channel)
            env.config.groups.push({ platform: "discord", discordBot: bot, id: guild_id + ":" + channel_id, flags: [true, false, true, false] });
        await respond(env, { ...event, guild_id, channel_id, member: { user: { id: "another" } } });
    }
    env.config.discord.push({ id: other, key: otherKey, token: "fixture" });
    env.config.groups.push({ platform: "discord", discordBot: otherKey, id: pair, flags: [true, false, true, false] });
    await respond(env, { ...event, application_id: other });
    assert.equal(sessions.length, 5);
    assert.equal(sessions[0], sessions[1]);
    assert.equal(new Set(sessions).size, 4);
    assert.doesNotMatch(JSON.stringify(calls.slice(-4)), /allowed-docs|secret-other/);
    assert.equal(DB.prepare("SELECT count(*) AS n FROM messages").first("n"), 0);
});

test("Discord bots isolate menus, history, sync cursors and management on the same channel", async (t) => {
    const DB = database(t);
    const env = fixture({ DB, DISCORD_BOT_TOKEN: "test", DISCORD_APPLICATION_ID: app,
        DISCORD_CHANNELS: pair, DISCORD_CONTEXT_CHANNELS: pair });
    await admin.request("/setup", { method: "POST" }, env);
    const third = "130000000000000005";
    for (const id of [other, third]) {
        const key = "discord:" + id;
        env.config.discord.push({ id, key, token: "fixture" });
        env.config.groups.push({ platform: "discord", discordBot: key, id: pair, flags: [true, id === other, false, id === other] });
    }
    const get = async (path, bot) => (await admin.request(path + "?bot=" + bot, {}, env)).json();
    const initial = await get("/commands", otherKey);
    const command = { command: "info", description: "demo", url: "https://example.org", method: "GET", enabled: true, reply: "text" };
    const put = () => admin.request("/commands?bot=" + otherKey, {
        method: "PUT", body: JSON.stringify({ version: initial.version, commands: [command] }),
    }, env);
    assert.equal((await put()).status, 200);
    assert.equal((await put()).status, 409);
    assert.deepEqual((await get("/commands", bot)).commands, []);
    assert.deepEqual((await get("/commands", "discord:" + third)).commands, []);
    assert.equal((await get("/commands", otherKey)).commands[0].command, "info");
    const after = [];
    const writes = [];
    const target = "150000000000000005";
    t.mock.method(globalThis, "fetch", async (url, init) => {
        const endpoint = new URL(url);
        if (init.method !== "GET") {
            writes.push(endpoint.pathname);
            return Response.json({});
        }
        after.push(endpoint.searchParams.get("after"));
        return Response.json([{ id: target, channel_id: channel, author: { id: app, username: "sample" },
            timestamp: new Date().toISOString(), content: "sample" }]);
    });
    const post = (action, bot) => admin.request("/discord/" + action + "?bot=" + bot, {
        method: "POST", body: JSON.stringify({ id: pair, action: "delete", target }),
    }, env);
    assert.equal((await post("sync", otherKey)).status, 200);
    await syncDiscordMessages(env);
    await syncDiscordMessages(env);
    assert.deepEqual(after, [null, null, target, target]);
    assert.equal((await post("manage", bot)).status, 403);
    assert.equal((await post("manage", otherKey)).status, 200);
    assert.deepEqual(writes, ["/api/v10/applications/" + other + "/commands",
        "/api/v10/channels/" + channel + "/messages/" + target]);
    for (const key of [bot, otherKey]) {
        const rows = await get("/list/messages", key);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].scope, key + ":" + pair);
        assert.equal(rows[0].state === "deleted", key === otherKey);
    }
});

test("confirmed Discord sync verifies global scopes before removing duplicate guild menus", async (t) => {
    const env = fixture({ DB: database(t), DISCORD_BOT_TOKEN: "fixture", DISCORD_APPLICATION_ID: app,
        DISCORD_CHANNELS: pair, DISCORD_ASK_CHANNELS: pair });
    const disabledGuild = "110000000000000008";
    env.config.groups.push({ platform: "discord", discordBot: bot, id: disabledGuild + ":" + channel, flags: [false, true, false, false] });
    env.config.groups.push({ platform: "discord", discordBot: otherKey, id: pair, flags: [true, false, true, false] });
    await admin.request("/setup", { method: "POST" }, env);
    const { module: { respond } } = await runnerImport("./src/discord/commands.ts");
    const command = { command: "weather", enabled: true, description: "Weather", url: "https://example.org/", reply: "text", method: "GET" };
    env.DB.prepare("INSERT INTO discord_commands VALUES(?,?)").bind(bot, JSON.stringify({
        commands: [command, { ...command, command: "off", enabled: false }], version: "v1",
    })).run();
    const base = "/api/v10/applications/" + app;
    const writes = [];
    const registered = new Map();
    let failGuild = false;
    let duplicate = false;
    let stale = false;
    t.mock.method(globalThis, "fetch", async (url, init) => {
        const endpoint = new URL(url);
        assert.equal(endpoint.hostname, "discord.com");
        if (init.method === "GET") {
            const rows = registered.get(endpoint.pathname);
            if (duplicate && endpoint.pathname.includes("/guilds/")) return Response.json([{ type: 1, name: "mo" }]);
            if (stale && endpoint.pathname === base + "/commands") return Response.json(rows.map(c => ({ ...c, contexts: [1] })));
            return Response.json(rows);
        }
        const body = JSON.parse(init.body);
        if (init.method === "PATCH") {
            writes.push(body.content);
            return Response.json({});
        }
        assert.equal(init.method, "PUT");
        writes.push([endpoint.pathname, body.map(c => c.name)]);
        if (failGuild && endpoint.pathname.includes("/guilds/")) return Response.json({ message: "Forbidden", code: 50013 }, { status: 403 });
        registered.set(endpoint.pathname, body.map(c => ({ type: 1, ...c })));
        return Response.json([]);
    });
    for (const name of ["mo", "se"]) {
        await respond(env, { type: 2, application_id: app, guild_id: guild, channel_id: channel,
            token: "fixture", locale: "en-US", data: { type: 1, name } });
    }
    assert.deepEqual(writes.splice(0), ["This command is disabled.", "This command is disabled."]);
    const sync = () => admin.request("/discord/sync?bot=" + bot + "&reset=1", { method: "POST" }, env);
    const global = [base + "/commands", ["ping", "weather", "ask"]];
    const current = [base + "/guilds/" + guild + "/commands", []];
    stale = true;
    assert.equal((await sync()).status, 502);
    assert.deepEqual(writes.splice(0), [global]);
    stale = false;
    failGuild = true;
    assert.equal((await sync()).status, 502);
    assert.deepEqual(writes.splice(0), [global, current]);
    failGuild = false;
    duplicate = true;
    assert.equal((await sync()).status, 502);
    assert.deepEqual(writes.splice(0), [global, current]);
    duplicate = false;
    assert.equal((await sync()).status, 200);
    assert.deepEqual(writes.splice(0), [global, current, [base + "/guilds/" + disabledGuild + "/commands", []]]);
    assert.deepEqual(registered.get(global[0]).map(c => c.contexts), [[0, 1], [0, 1], [0]]);
    env.config.groups = [];
    assert.equal((await admin.request("/commands?bot=" + bot, {}, env)).status, 200);
    assert.equal((await admin.request("/commands?bot=" + otherKey, {}, env)).status, 404);
    assert.equal((await sync()).status, 200);
    assert.deepEqual(writes.splice(0), [[global[0], ["ping", "weather"]]]);
    assert.deepEqual(registered.get(global[0]).map(c => c.contexts), [[0, 1], [0, 1]]);
    stale = true;
    assert.equal((await sync()).status, 502);
});
