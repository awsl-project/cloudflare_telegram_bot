import assert from "node:assert/strict";
import { database } from "./d1.mjs";
import test from "node:test";
import { Hono } from "hono";
import { Telegram } from "telegraf";
import { runnerImport } from "vite";

const {
    module: { admin },
} = await runnerImport("./src/admin/routes.ts");
const {
    module: { auth },
} = await runnerImport("./src/admin/auth.ts");
const {
    module: { newTelegramBot },
} = await runnerImport("./src/telegram.ts");

test("initialization, editing and slash commands share the enabled D1 menu", async (t) => {
    const env = { ADMIN_SECRET: "test", TELEGRAM_BOT_TOKENS: "1:test,2:test", DB: database(t) };
    const calls = [];
    t.mock.method(Telegram.prototype, "callApi", async function (method, args) {
        calls.push({ method, args, token: this.token });
        return true;
    });
    const app = new Hono().use("/admin/*", auth).route("/admin", admin);
    const request = (path, method = "GET", data) =>
        app.request(
            "/admin/" + path,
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
    assert.equal((await app.request("/admin/commands", {}, env)).status, 401);
    assert.equal((await request("setup", "POST")).status, 200);
    const original = await (await request("commands")).json();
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
    const write = await request("commands", "PUT", {
        version: original.version,
        commands: [current, { ...current, command: "disabled", enabled: false }],
    });
    const saved = await write.json();
    assert.equal(saved.synced, true);
    const expected = [
        ["start", "news"],
        ["start", "news"],
    ];
    assert.deepEqual(menus(), expected);
    calls.length = 0;
    assert.equal((await request("init", "POST")).status, 200);
    assert.deepEqual(
        calls.map((c) => c.method),
        ["setWebhook", "setWebhook", "setMyCommands", "setMyCommands"],
    );
    assert.deepEqual(
        calls.map((c) => c.token),
        ["1:test", "2:test", "1:test", "2:test"],
    );
    assert.deepEqual(menus(), expected);

    const bot = newTelegramBot(env, "1:test");
    bot.botInfo = { id: 1, username: "demo_bot", is_bot: true, first_name: "Demo" };
    const send = (text) =>
        bot.handleUpdate({
            update_id: 1,
            message: {
                chat: { id: 3, type: "private" },
                text,
                message_id: 1,
                entities: [{ type: "bot_command", offset: 0, length: text.length }],
            },
        });
    const hook = t.mock.method(globalThis, "fetch", async () => Response.json({ items: [{ text: "ok" }] }));
    await send("/start");
    assert.match(calls.at(-1).args.text, /\/news: News/);
    await send("/disabled");
    await send("/news@another_bot");
    assert.equal(hook.mock.callCount(), 0);
    await send("/news@demo_bot");
    assert.equal(hook.mock.callCount(), 1);
    assert.equal(calls.at(-1).args.text, "ok");
    assert.equal((await request("commands", "PUT", { version: saved.version, commands: [] })).status, 200);
    calls.length = 0;
    assert.equal((await request("init", "POST")).status, 200);
    assert.deepEqual(menus(), [["start"], ["start"]]);
    await send("/news");
    assert.equal(hook.mock.callCount(), 1);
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
    const env = { DB: database(t), TELEGRAM_BOT_TOKENS: "1:test", TELEGRAM_WEBHOOK_HOST: "bot.example.org" };
    await admin.request("/setup", { method: "POST" }, env);
    env.DB.prepare("INSERT INTO settings VALUES(5,?)").bind(JSON.stringify({host: env.TELEGRAM_WEBHOOK_HOST})).run();
    const url = "https://bot.example.org/webhook/telegram/0";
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
            assert.ok(args.secret_token);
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
});
