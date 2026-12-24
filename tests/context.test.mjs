import assert from "node:assert/strict";
import test from "node:test";
import { runnerImport } from "vite";
import { database } from "./d1.mjs";

const {
    module: { setup, cleanup },
} = await runnerImport("./src/database.ts");
const {
    module: { defaults, updateSettings },
} = await runnerImport("./src/settings.ts");
const {
    module: { newTelegramBot },
} = await runnerImport("./src/telegram.ts");
const {
    module: { history },
} = await runnerImport("./src/messages/store.ts");
const {
    module: { groupTools },
} = await runnerImport("./src/agent/tools.ts");
const {
    module: { classify },
} = await runnerImport("./src/moderation/index.ts");
const {
    module: { syncWiki, searchWiki },
} = await runnerImport("./src/agent/wiki.ts");

test("mentions, memory, history tools and cleanup isolate topics and distinguish senders", async (t) => {
    const jobs = [],
        evicted = [];
    const env = {
        ADMIN_SECRET: "test",
        CONTEXT_CHAT_IDS: "-2",
        AI_CHAT_IDS: "-2",
        DB: database(t),
        AGENT: {
            getByName: (name) => ({
                enqueue: (m) => jobs.push({ name, m }),
                evictThrough: (mid) => evicted.push({ name, mid }),
            }),
        },
    };
    await setup(env.DB);
    const bot = newTelegramBot(env, "1:test");
    bot.botInfo = { id: 1, username: "demo_bot", is_bot: true, first_name: "Test" };
    for (const [mid, topic, id] of [
        [11, null, 5],
        [12, 3, 5],
        [13, 4, 6],
        [14, 3, 6],
    ]) {
        await bot.handleUpdate({
            update_id: mid,
            message: {
                message_id: mid,
                date: Math.floor(Date.now() / 1000),
                chat: { id: -2, type: "supergroup", title: "Test" },
                from: { id, is_bot: false },
                text: "@demo_bot Could you help introduce this project",
                entities: [{ type: "mention", offset: 0, length: 9 }],
                is_topic_message: !!topic,
                message_thread_id: topic,
                reply_to_message: { message_id: mid - 1 },
            },
        });
    }
    assert.equal(jobs.length, 4);
    const audit = env.DB.prepare("SELECT detail FROM audit_events WHERE event='message' AND mid=12").first();
    assert.equal(JSON.parse(audit.detail).result, "queued");
    assert.equal(JSON.parse(audit.detail).topic, 3);
    assert.ok(!audit.detail.includes("introduce"));
    assert.ok(jobs.every((j) => j.m.mention));
    assert.equal(new Set(jobs.map((j) => j.name)).size, 3);
    assert.equal(jobs[1].name, jobs[3].name);
    assert.notEqual(jobs[1].m.sender, jobs[3].m.sender);
    assert.equal(jobs[0].m.sender, jobs[1].m.sender);
    assert.deepEqual(
        (await history(env.DB, "1:-2", 3, 14, 20)).map((x) => x.mid),
        [12],
    );
    assert.deepEqual(
        (await history(env.DB, "1:-2", null, 14, 20)).map((x) => x.mid),
        [11],
    );
    for (const tool of groupTools(env, jobs[3].m, true, defaults)) {
        const result = await tool.execute({ mid: 14 });
        const ids = JSON.parse(result.output[0].text)
            .map((x) => x.mid)
            .sort();
        assert.deepEqual(ids, tool.name === "get_reply_chain" ? [14] : [12, 14]);
    }
    env.DB.prepare("INSERT INTO settings VALUES(1,?)").bind('{"days":0,"count":0}').run();
    await cleanup(env);
    assert.equal(evicted.length, 0);
    env.DB.prepare("UPDATE settings SET value=? WHERE id=1").bind('{"days":0,"count":3}').run();
    await cleanup(env);
    assert.deepEqual(evicted, [{ name: jobs[0].name, mid: 11 }]);
    assert.equal(env.DB.prepare("SELECT min(mid) FROM audit_events").first("min(mid)"), 12);
});

test("classification rejects invented evidence and sends only the target message", async (t) => {
    const body = "@demo_bot Could you help introduce this project";
    const answers = [
        { kind: "ad", evidence: "域名注册" },
        { kind: "question" },
        { kind: "ad", evidence: "推广域名" },
    ];
    const inputs = [];
    t.mock.method(globalThis, "fetch", async (_, init) => {
        inputs.push(JSON.parse(JSON.parse(init.body).messages.at(-1).content));
        return Response.json({
            choices: [
                {
                    message: {
                        content: JSON.stringify({ confidence: 0.95, reason: "test", ...answers.shift() }),
                    },
                },
            ],
        });
    });
    const env = { OPENAI_API_URL: "https://example.org" };
    assert.equal((await classify(env, body, defaults)).kind, "question");
    assert.deepEqual(inputs, [{ message: body }, { message: body }]);
    assert.equal((await classify(env, "推广域名", defaults)).kind, "ad");
});

test("settings merge old values and Wiki sync follows added, edited and removed documents", async (t) => {
    const env = { DB: database(t) };
    const config = updateSettings(defaults, {
        repo: "org/project",
        docs: "docs",
        wiki: "https://docs.example.org",
        days: 0,
    });
    assert.equal(updateSettings(config, { cooldown: 10 }).days, 0);
    for (const patch of [
        { adThreshold: 101 },
        { replyThreshold: -1 },
        { repo: "x/.." },
        { docs: "../private" },
        { verify: "missing" },
    ])
        assert.throws(() => updateSettings(config, patch));
    let entries = ["one", "two"],
        rev = 1,
        downloads = 0;
    t.mock.method(globalThis, "fetch", async (url) => {
        if (url.startsWith("https://api.github.com/"))
            return Response.json({
                sha: "head",
                tree: entries.map((p) => ({
                    type: "blob",
                    path: "docs/" + p + ".md",
                    sha: p === "one" ? String(rev) : p,
                    size: 100,
                })),
            });
        downloads++;
        return new Response("# Page " + rev);
    });
    await syncWiki(env, config);
    await syncWiki(env, config);
    assert.equal(downloads, 2);
    entries = ["one", "three"];
    rev++;
    await syncWiki(env, config);
    const pages = await searchWiki(env.DB, config, "three");
    assert.deepEqual(
        pages.map((p) => p.path),
        ["three", "one"],
    );
    assert.equal(pages[1].title, "Page 2");
});

test("membership audit keeps distinct ban and unban events without storing identities", async (t) => {
    const env = { ADMIN_SECRET: "test", MODERATION_CHAT_IDS: "-5", DB: database(t) };
    await setup(env.DB);
    await setup(env.DB);
    const bot = newTelegramBot(env, "1:test");
    bot.botInfo = { id: 1, is_bot: true, username: "demo_bot", first_name: "Test" };
    const user = { id: 123456789, is_bot: false, first_name: "Sensitive" };
    const kicked = { user, status: "kicked", until_date: 0 };
    const update = {
        chat: { type: "supergroup", id: -5 },
        date: 1700000000,
        from: { id: 987654321, is_bot: false },
        old_chat_member: { user, status: "member" },
        new_chat_member: kicked,
    };
    for (let i = 0; i < 2; i++) await bot.handleUpdate({ update_id: 11, chat_member: update });
    await bot.handleUpdate({
        update_id: 12,
        chat_member: { ...update, from: bot.botInfo, old_chat_member: kicked, new_chat_member: { user, status: "left" } },
    });
    await bot.handleUpdate({ update_id: 13, chat_member: { ...update, chat: { ...update.chat, id: -6 } } });
    const { module: { records } } = await runnerImport("./src/admin/records.ts");
    const list = async (query) => (await records.request("/audit" + query, {}, env)).json();
    const events = await list("");
    assert.equal(events.length, 2);
    assert.doesNotMatch(JSON.stringify(events), /123456789|987654321|Sensitive/);
    const [unban, ban] = events;
    assert.equal(ban.sender, unban.sender);
    assert.equal(ban.detail.actor, "other_user");
    assert.equal(ban.detail.after.until, 0);
    assert.equal(unban.detail.actor, "bot");
    assert.equal(unban.detail.before.status, "kicked");
    assert.equal(unban.detail.after.status, "left");
    assert.deepEqual(await list("?event=membership&sender=" + ban.sender + "&before=" + unban.id), [ban]);
    env.DB.prepare("UPDATE audit_events SET recorded=unixepoch()-31*86400").run();
    await cleanup(env);
    assert.deepEqual(await list(""), []);
});
