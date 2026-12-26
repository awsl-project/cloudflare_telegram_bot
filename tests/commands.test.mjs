import { createHmac } from "node:crypto";
import assert from "node:assert/strict";
import { database, fixture } from "./d1.mjs";
import test from "node:test";
import { Hono } from "hono";
import { Telegram, Telegraf } from "telegraf";
import { runnerImport } from "vite";

const {
    module: { admin },
} = await runnerImport("./src/admin/routes.ts");
const {
    module: { auth },
} = await runnerImport("./src/admin/auth.ts");
const {
    module: { newTelegramBot, telegramWebhooks },
} = await runnerImport("./src/telegram.ts");

test("initialization, editing and slash commands share the enabled D1 menu", async (t) => {
    const env = fixture({ ADMIN_SECRET: "test", TELEGRAM_BOT_TOKENS: "1:test,2:test", DB: database(t) });
    env.config.groups.push({ platform: "telegram", id: "-22", flags: Array(6).fill(false), bots: ["1"] });
    const calls = [];
    const urls = new Map();
    t.mock.method(Telegram.prototype, "callApi", async function (method, args) {
        calls.push({ method, args, token: this.token });
        if (method === "setWebhook") urls.set(this.token, args.url);
        if (method === "getWebhookInfo") return {url: urls.get(this.token), pending_update_count: 0};
        if (method === "getMyCommands") return [{command: "start"}];
        return true;
    });
    const app = new Hono().use("/api/*", auth).route("/api", admin);
    const request = (path, method = "GET", data) =>
        app.request(
            "/api/" + path,
            {
                method,
                headers: { "x-admin-auth": "test", "Content-Type": "application/json" },
                body: JSON.stringify(data),
            },
            env,
        );
    const menus = () =>
        calls
            .filter((c) => c.method === "setMyCommands")
            .map((c) => c.args.commands.map((row) => row.command));
    assert.equal((await app.request("/api/commands", {}, env)).status, 401);
    assert.equal((await request("setup", "POST")).status, 200);
    const original = await (await request("commands?bot=1")).json();
    assert.deepEqual(original.commands, []);
    const current = {
        url: "https://example.org/news",
        method: "GET",
        reply: "text",
        enabled: true,
        command: "news",
        description: "News",
        path: "$.items[0].text",
    };
    const write = await request("commands?bot=1", "PUT", {
        version: original.version,
        commands: [current, { ...current, command: "disabled", enabled: false }],
    });
    const saved = await write.json();
    assert.equal(saved.synced, true);
    assert.equal((await request("commands")).status, 404);
    assert.equal((await request("commands?bot=999")).status, 404);
    assert.deepEqual((await (await request("commands?bot=2")).json()).commands, []);
    const expected = [
        ["start", "news"],
    ];
    assert.deepEqual(menus(), expected);
    calls.length = 0;
    assert.equal((await request("init?bot=1", "POST")).status, 200);
    assert.deepEqual(
        calls.map((c) => c.method),
        ["setWebhook", "setMyCommands", "getWebhookInfo", "getMyCommands"],
    );
    assert.deepEqual(
        calls.map((c) => c.token),
        Array(4).fill("1:test"),
    );
    assert.deepEqual(menus(), expected);

    const bot = newTelegramBot(env, "1:test");
    bot.botInfo = { id: 1, username: "demo_bot", is_bot: true, first_name: "Demo" };
    const send = (text, language_code, chat = { id: 3, type: "private" }) =>
        bot.handleUpdate({
            update_id: 1,
            message: {
                chat,
                from: { id: 3, is_bot: false, first_name: "Test",language_code },
                text,
                message_id: 1,
                entities: [{ type: "bot_command", offset: 0, length: text.length }],
            },
        });
    const hook = t.mock.method(globalThis, "fetch", async () => Response.json({ items: [{ text: "ok" }] }));
    await send("/start");
    assert.match(calls.at(-1).args.text, /\/news: News/);
    await send("/start","en");
    assert.match(calls.at(-1).args.text,/Welcome!.*\n\n\/start: Get started/);
    await send("/start","zh-hans");
    assert.match(calls.at(-1).args.text,/欢迎使用/);
    await send("/disabled");
    await send("/news@another_bot");
    assert.equal(hook.mock.callCount(), 0);
    await send("/news@demo_bot");
    assert.equal(hook.mock.callCount(), 1);
    assert.equal(calls.at(-1).args.text, "ok");
    for (const id of [-22, -33]) {
        const group = { id, type: "supergroup", title: "Demo" };
        await send("/ping", "en", group);
        assert.equal(calls.at(-1).args.text, "pong");
        await send("/start", "en", group);
        assert.match(calls.at(-1).args.text, /\/news: News/);
        await send("/news@demo_bot", "en", group);
        assert.equal(calls.at(-1).args.text, "ok");
    }
    assert.equal(hook.mock.callCount(), 3);
    assert.equal((await request("commands?bot=1", "PUT", { version: saved.version, commands: [] })).status, 200);
    calls.length = 0;
    assert.equal((await request("init?bot=1", "POST")).status, 200);
    assert.deepEqual(menus(), [["start"]]);
    await send("/news");
    assert.equal(hook.mock.callCount(), 3);
});

test("Webhook templates escape member input and preserve disabled argument forwarding", async (t) => {
    const {
        module: { validate },
    } = await runnerImport("./src/commands/catalog.ts");
    const {
        module: { invoke },
    } = await runnerImport("./src/commands/webhook.ts");
    const command = {
        command: "news",
        description: "News",
        enabled: true,
        method: "POST",
        reply: "text",
        url: "https://example.org/news",
        passArgs: true,
        headers: { "X-Version": "v2" },
        body: { params: ["{{args}}", "/{{command}}"] },
    };
    const hook = t.mock.method(globalThis, "fetch", async () => new Response("ok"));
    const input = 'a"},"extra":"{{command}}';
    for (const passArgs of [true, false]) {
        await invoke(validate([{ ...command, passArgs }])[0], input);
        const init = hook.mock.calls.at(-1).arguments[1];
        assert.equal(init.redirect, "manual");
        assert.equal(init.headers.get("X-Version"), "v2");
        assert.deepEqual(JSON.parse(init.body), { params: [passArgs ? input : "", "/news"] });
    }
    assert.throws(() => validate([{ ...command, headers: { Host: "bad" } }]));
    assert.throws(() => validate([{ ...command, headers: { Authorization: "bad" } }]));
});

test("webhook migration verifies the new hostname and menu before recording completion", async (t) => {
    const { module: { migrateWebhook } } = await runnerImport("./src/admin/bots.ts");
    const env = fixture({ DB: database(t), TELEGRAM_BOT_TOKENS: "1:test", TELEGRAM_WEBHOOK_HOST: "bot.example.org" });
    await admin.request("/setup", { method: "POST" }, env);
    env.DB.prepare("INSERT INTO settings VALUES(5,?)").bind(JSON.stringify({host: env.TELEGRAM_WEBHOOK_HOST})).run();
    const derive = label => createHmac("sha256", "1:test").update(label).digest("hex");
    const url = "https://bot.example.org/webhook/telegram/" + derive("webhook-path").slice(0, 32);
    let ready = false;
    t.mock.method(globalThis, "fetch", async (target, init) => {
        assert.equal(target, url);
        assert.equal(init.redirect, "manual");
        return ready ? new Response(null, { status: 401, headers: { "X-Webhook-Channel": "telegram" } })
            : Response.redirect("https://login.example.org/");
    });
    let registrations = 0;
    t.mock.method(Telegram.prototype, "callApi", async (method, args) => {
        if (method === "setWebhook") {
            registrations++;
            assert.equal(args.url, url);
            assert.equal(args.secret_token, derive("telegram-webhook"));
        }
        if (method === "getWebhookInfo") return { url: registrations > 1 ? url : "", pending_update_count: 0 };
        if (method === "getMyCommands") return [{ command: "start" }];
        return true;
    });
    await assert.rejects(migrateWebhook(env), /route is not ready/);
    assert.equal(registrations, 0);
    ready = true;
    await assert.rejects(migrateWebhook(env), /verification failed/);
    await migrateWebhook(env);
    await migrateWebhook(env);
    assert.equal(registrations, 2);
    assert.ok(!env.DB.prepare("SELECT value FROM settings WHERE id=5").first("value").includes(url));
    const status = await (await admin.request("/status?bot=1", {}, env)).json();
    assert.equal(status.info.configured, true);
    assert.equal(status.info.url, undefined);
});

test("callback paths stay with the bot when reordered and require the matching independent secret", async t => {
    const tokens = ["1:test", "2:test"];
    const env = fixture({ TELEGRAM_BOT_TOKENS: [...tokens].reverse().join(",") });
    const derive = (token, label) => createHmac("sha256", token).update(label).digest("hex");
    const path = token => "/webhook/telegram/" + derive(token, "webhook-path").slice(0, 32);
    const delivered = [];
    t.mock.method(Telegraf.prototype, "handleUpdate", async function () {
        delivered.push(this.telegram.token);
    });
    const post = async (url, secret, body = "{}") => (await telegramWebhooks.request(url, {
        method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": secret }, body,
    }, env)).status;
    const secret = token => derive(token, "telegram-webhook");
    assert.equal(await post(path(tokens[0]), "", "bad json"), 401);
    assert.equal(await post(path(tokens[0]), secret(tokens[1])), 401);
    assert.equal(await post(path(tokens[0]), derive(tokens[0], "webhook-path")), 401);
    assert.equal(await post(path("1:old"), secret(tokens[0])), 404);
    assert.equal(await post("/webhook/telegram/0", secret(tokens[0])), 404);
    assert.equal(await post("/telegram/webhook/0", secret(tokens[0])), 404);
    for (const token of tokens) assert.equal(await post(path(token), secret(token)), 200);
    assert.deepEqual(delivered, tokens);
});

test("confirmed Telegram reset keeps the enabled default menu and clears only this bot's known overrides", async (t) => {
    const env = fixture({ DB: database(t), TELEGRAM_BOT_TOKENS: "1:test,2:test" });
    env.config.groups = ["1", "2"].map(id => ({ platform: "telegram", id: "-" + id, bots: [id], flags: [] }));
    await admin.request("/setup", { method: "POST" }, env);
    const calls = [];
    let failing;
    t.mock.method(Telegram.prototype, "callApi", async function (method, args) {
        assert.ok(this.token.startsWith("1:"));
        calls.push({ method, ...args });
        if (failing === method) throw Error("unavailable");
        return true;
    });
    const old = await (await admin.request("/commands?bot=1", {}, env)).json();
    const cmd = { command: "weather", enabled: true, description: "Weather", url: "https://example.org/", reply: "text", method: "GET" };
    await admin.request("/commands?bot=1", { method: "PUT", body: JSON.stringify({
        version: old.version, commands: [cmd, { ...cmd, command: "old", enabled: false }],
    }) }, env);
    assert.deepEqual(calls.map(c => c.method), ["setMyCommands"]);
    const sync = async () => {
        calls.length = 0;
        return (await admin.request("/commands/sync?bot=1&reset=1", { method: "POST" }, env)).json();
    };
    assert.equal((await sync()).synced, true);
    assert.equal(calls[0].method, "setMyCommands");
    assert.deepEqual(calls[0].commands.map(c => c.command), ["start", "weather"]);
    const cleared = calls.slice(1);
    assert.ok(cleared.every(c => c.method === "deleteMyCommands"));
    assert.ok(cleared.every(c => !c.scope.chat_id || c.scope.chat_id === -1));
    for (const type of ["default", "all_group_chats", "all_private_chats", "all_chat_administrators", "chat", "chat_administrators"]) {
        assert.deepEqual(cleared.filter(c => c.scope.type === type).map(c => c.language_code),
            type === "default" ? ["zh", "en"] : ["", "zh", "en"]);
    }
    failing = "setMyCommands";
    assert.equal((await sync()).synced, false);
    assert.equal(calls.length, 1);
    failing = "deleteMyCommands";
    assert.equal((await sync()).synced, false);
});
