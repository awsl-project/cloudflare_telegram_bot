import assert from "node:assert/strict";
import test from "node:test";
import { runnerImport } from "vite";
import { database, fixture } from "./d1.mjs";

const {
    module: { admin },
} = await runnerImport("./src/admin/routes.ts");
const {
    module: { setup },
} = await runnerImport("./src/database.ts");
const {
    module: { migrateBots, resolveScope, scopedSettings },
} = await runnerImport("./src/profiles.ts");
const {
    module: { librariesFor },
} = await runnerImport("./src/agent/wiki.ts");
const {
    module: { newTelegramBot },
} = await runnerImport("./src/telegram.ts");

test("upgrade preserves data, rules and commands, scopes overrides by bot and group, and never reseeds", async (t) => {
    const DB = database(t);
    const env = fixture({
        DB,
        AGENT: { getByName: () => ({ enqueue: async () => {} }) },
        ADMIN_SECRET: "test",
        TELEGRAM_BOT_TOKENS: "10:a,20:b",
        CONTEXT_CHAT_IDS: "-2,-3",
        MODERATION_CHAT_IDS: "-2",
        VERIFY_CHAT_IDS: "-3",
    });
    const req = (path, data) =>
        admin.request(path, data ? { method: "PUT", body: JSON.stringify(data) } : {}, env);
    const summary = async () => (await req("/summary")).json();
    await setup(DB);
    DB.prepare("DROP TABLE bot_profiles").run();
    DB.prepare("INSERT INTO settings VALUES(1,?)")
        .bind(
            JSON.stringify({
                days: 14,
                adThreshold: 79,
                instructions: "旧提示词",
                libraries: [
                    {
                        name: "群文档",
                        repo: "org/doc",
                        docs: "",
                        wiki: "",
                        branch: "main",
                        groups: ["telegram:-2"],
                    },
                ],
            }),
        )
        .run();
    DB.prepare("INSERT INTO settings VALUES(2,?)")
        .bind(JSON.stringify({ version: "v1", commands: [{ command: "news" }] }))
        .run();
    DB.prepare("INSERT INTO settings VALUES(3,?)").bind('{"telegram:-2":"社区"}').run();
    DB.prepare("INSERT INTO messages(scope,mid,body,sent) VALUES('10:-2',1,'hello',unixepoch())").run();
    const first = await summary();
    assert.equal(first.settings.days, 14);
    assert.equal(first.groups.find((g) => g.id === "-2").nickname, "社区");
    assert.equal(first.stats.total, 1);
    assert.equal(first.bots.length, 2);
    assert.ok(!JSON.stringify(first).includes("10:a"));
    assert.equal((await resolveScope(env, "10:-2")).moderate, true);
    assert.equal((await resolveScope(env, "20:-3")).moderate, false);
    assert.equal((await resolveScope(env, "10:-3")).verify, true);
    assert.equal(await resolveScope(env, "10:-4"), null);
    const read = async (id) => (await (await req("/commands?bot=" + id)).json()).commands;
    assert.deepEqual(await read("10"), [{ command: "news" }]);
    const save = async (data) =>
        req("/bots/10", { version: (await summary()).bots.find((b) => b.id === "10").version, ...data });
    assert.equal((await save({ group: "-4", rules: { adThreshold: 50 } })).status, 400);
    assert.equal((await save({ rules: { days: 1 } })).status, 400);
    assert.equal((await save({ rules: { switches: { keep: "true" } } })).status, 400);
    assert.equal((await save({ libraries: ["bad"] })).status, 400);
    assert.equal(
        (await save({ group: "-2", rules: { adThreshold: 61, switches: { moderate: false } } })).status,
        200,
    );
    assert.equal((await save({ rules: { adThreshold: 84, instructions: "新提示词" } })).status, 200);
    assert.equal(
        (await req("/bots/10", { version: first.bots[0].version, rules: { adThreshold: 0 } })).status,
        409,
    );
    const config = async (id, chat) => scopedSettings(env, (await resolveScope(env, id + ":" + chat)).owner, chat);
    assert.equal((await config("10", "-2")).adThreshold, 61);
    assert.equal((await config("10", "-3")).adThreshold, 84);
    assert.equal((await config("20", "-2")).adThreshold, 79);
    assert.equal((await config("10", "-2")).instructions, "新提示词");
    assert.equal((await config("20", "-2")).instructions, "旧提示词");
    assert.equal((await resolveScope(env, "10:-2")).moderate, false);
    assert.equal((await resolveScope(env, "20:-2")).moderate, true);
    assert.equal(librariesFor(await config("10", "-3"), "10:-3").length, 0);
    assert.equal(librariesFor(await config("10", "-2"), "10:-2").length, 1);
    assert.equal((await save({ libraries: [] })).status, 200);
    assert.equal((await save({ group: "-2", rules: {} })).status, 200);
    env.config.telegram = ["20:rotated","10:rotated","30:new"];
    for (const group of env.config.groups) group.bots.push("30");
    await migrateBots(env);
    await migrateBots(env);
    assert.equal((await config("10", "-2")).adThreshold, 84);
    assert.equal((await config("10", "-2")).libraries.length, 0);
    assert.equal((await config("20", "-2")).libraries.length, 1);
    assert.equal((await config("30", "-2")).libraries.length, 0);
    assert.equal((await resolveScope(env, "30:-2")).keep, false);
    assert.deepEqual(await read("30"), []);
    assert.deepEqual(await read("20"), [{ command: "news" }]);
    assert.equal((await summary()).stats.total, 1);
    assert.equal((await save({ rules: { switches: { keep: false } } })).status, 200);
    for (const id of [10, 20]) {
        const bot = newTelegramBot(env, id + ":rotated");
        bot.botInfo = { id, username: "demo_bot", is_bot: true, first_name: "Bot" };
        await bot.handleUpdate({
            update_id: 2,
            message: {
                message_id: 2,
                chat: { id: -2, type: "supergroup", title: "群组" },
                text: "测试",
                date: Math.floor(Date.now() / 1000),
                from: { id: 5, is_bot: false, first_name: "test" },
            },
        });
    }
    assert.deepEqual(
        (await (await req("/list/messages?bot=10")).json()).map((r) => r.body),
        ["hello"],
    );
    assert.deepEqual(
        (await (await req("/list/messages?bot=20")).json()).map((r) => r.body),
        ["测试"],
    );
});

test("bot notification preferences suppress only matching reviews on the selected device", async (t) => {
    const {
        module: { notify },
    } = await runnerImport("./src/moderation/push.ts");
    const webpush = await import("web-push");
    const DB = database(t);
    const env = fixture({
        DB,
        TELEGRAM_BOT_TOKENS: "1:a,2:b",
        VAPID_KEYS: JSON.stringify(webpush.generateVAPIDKeys()),
        VAPID_SUBJECT: "mailto:test@example.org",
    });
    await setup(DB);
    const keys = webpush.generateVAPIDKeys();
    const body = JSON.stringify({
        device: "test",
        subscription: {
            endpoint: "https://fcm.googleapis.com/fcm/send/test",
            keys: { auth: "AAAAAAAAAAAAAAAAAAAAAA", p256dh: keys.publicKey },
        },
    });
    const subscribe = () => admin.request("/devices", { method: "POST", body }, env);
    const { id } = await (await subscribe()).json();
    for (const n of [1, 2])
        DB.prepare("INSERT INTO reviews(id,scope) VALUES(?,?)")
            .bind("r" + n, n + ":-1")
            .run();
    const toggle = (enabled) =>
        admin.request("/devices/" + id + "/bots/1", { method: "PUT", body: JSON.stringify({ enabled }) }, env);
    const calls = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 201 }));
    assert.equal((await toggle(false)).status, 200);
    await subscribe();
    assert.equal(await notify(env, "r1"), 0);
    assert.equal(await notify(env, "r2"), 1);
    assert.equal((await toggle(true)).status, 200);
    assert.equal(await notify(env, "r1"), 1);
    assert.equal(calls.mock.callCount(), 2);
});
