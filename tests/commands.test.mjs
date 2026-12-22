import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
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
    const sqlite = new DatabaseSync(":memory:");
    t.after(() => sqlite.close());
    const env = {
        ADMIN_SECRET: "test",
        TELEGRAM_BOT_TOKENS: "1:test,2:test",
        MOYU_URL: "https://example.org/old",
        DB: {
            batch: (items) => items.map((item) => item.run()),
            prepare(sql) {
                let params = [];
                return {
                    bind(...args) {
                        params = args;
                        return this;
                    },
                    first(key) {
                        const row = sqlite.prepare(sql).get(...params);
                        return key ? row?.[key] : row;
                    },
                    all() {
                        return { results: sqlite.prepare(sql).all(...params) };
                    },
                    run() {
                        return { meta: sqlite.prepare(sql).run(...params) };
                    },
                };
            },
        },
    };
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
    const current = {
        ...original.commands[0],
        command: "news",
        description: "News",
        path: "$.items[0].text",
    };
    const write = await request("commands", "PUT", {
        version: original.version,
        commands: [current, { ...original.commands[0], enabled: false }],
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
    await send("/moyuban");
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
