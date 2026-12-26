import assert from "node:assert/strict";
import test from "node:test";
import { runnerImport } from "vite";
import { database, fixture } from "./d1.mjs";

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
    const env = fixture({
        ADMIN_SECRET: "test",
        TELEGRAM_BOT_TOKENS: "1:test",
        CONTEXT_CHAT_IDS: "-2",
        AI_CHAT_IDS: "-2",
        DB: database(t),
        AGENT: {
            getByName: (name) => ({
                enqueue: (m) => jobs.push({ name, m }),
                evictThrough: (mid) => evicted.push({ name, mid }),
            }),
        },
    });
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
                from: { id, is_bot: false, first_name:"Member "+id },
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
    const withQuote = async (reply) => (await history(env.DB, "1:-2", 3, 15, 1, reply)).map((x) => x.mid);
    assert.deepEqual(await withQuote(12), [12, 14]);
    assert.deepEqual(await withQuote(13), [14]);
    assert.deepEqual(await withQuote(14), [14]);
    for (const tool of groupTools(env, jobs[3].m, true, defaults)) {
        const result = await tool.execute({ mid: 14 });
        for (const item of JSON.parse(result.output[0].text)) {
            assert.equal(item.sender, item.mid===14?"Member 6":"Member 5");
            assert.equal(item.sameSpeaker,item.mid===14);
            assert.equal(item.senderId,undefined);
        }
        const ids = JSON.parse(result.output[0].text)
            .map((x) => x.mid)
            .sort();
        assert.deepEqual(ids, tool.name === "get_reply_chain" ? [14] : [12, 14]);
    }
    env.DB.prepare("INSERT OR REPLACE INTO settings VALUES(1,?)").bind('{"days":0,"count":0}').run();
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
    const env = fixture({ OPENAI_API_URL: "https://example.org" });
    assert.equal((await classify(env, body, defaults)).kind, "question");
    assert.deepEqual(inputs, [{ message: body }, { message: body }]);
    assert.equal((await classify(env, "推广域名", defaults)).kind, "ad");
});

test("settings merge old values and Wiki sync follows added, edited and removed documents", async (t) => {
    const env = fixture({ DB: database(t) });
    await setup(env.DB);
    const config = updateSettings(defaults, {
        libraries: [{ name: "Project", groups: "all", repo: "org/project", branch: "main", docs: "docs", wiki: "https://docs.example.org" }],
        days: 0,
    });
    assert.equal(updateSettings(config, { cooldown: 10 }).days, 0);
    for (const patch of [
        { adThreshold: 101 },
        { replyThreshold: -1 },
        { libraries: [{ ...config.libraries[0], repo: "x/.." }] },
        { libraries: [{ ...config.libraries[0], docs: "../private" }] },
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
    assert.deepEqual(await searchWiki(env.DB, config.libraries, "missing"), []);
    const pages = await searchWiki(env.DB, config.libraries, "three page");
    assert.deepEqual(
        pages.map((p) => p.path),
        ["three", "one"],
    );
    assert.equal(pages[1].title, "Page 2");
    env.DB.prepare("UPDATE wiki_docs SET body=CASE path WHEN 'one' THEN 'Setup 设置' ELSE 'Setup guide' END").run();
    const first = async question => (await searchWiki(env.DB, config.libraries, "setup", question))[0].path;
    assert.equal(await first("How do I set this up?"), "three");
    assert.equal(await first("怎么设置？"), "one");
});

test("membership audit keeps distinct ban and unban events with member and operator names", async (t) => {
    const env = fixture({ ADMIN_SECRET: "test", TELEGRAM_BOT_TOKENS: "1:test", MODERATION_CHAT_IDS: "-5", DB: database(t) });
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
    assert.equal(events[1].member.name,"Sensitive");
    assert.equal(events[1].member.id,"123456789");
    assert.equal(events[1].operator.id,"987654321");
    assert.equal(events[0].operator.username,"demo_bot");
    assert.equal((await list("?member=Sensitive")).length,2);
    assert.equal((await list("?sender=123456789")).length,2);
    assert.doesNotMatch(JSON.stringify(events), /U-|actorAlias/);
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

test("one group can combine global and shared libraries without accessing other groups' docs or Issues", async t => {
    const { module: { importSettings } } = await runnerImport("./src/settings.ts");
    const env = fixture({ DB: database(t) });
    await setup(env.DB);
    const old = { repo: "org/global", branch: "main", docs: "docs", wiki: "https://docs.example.org/" };
    env.DB.prepare("INSERT INTO settings VALUES (1, ?)").bind(JSON.stringify(old)).run();
    const migrated = await importSettings(env.DB);
    assert.deepEqual(migrated.libraries, [{ ...old, name: old.repo, groups: "all" }]);
    const groups = ["telegram:-2", "telegram:-3", "telegram:-4"];
    const shared = { ...old, name: "Shared", repo: "org/shared", groups: groups.slice(0, 2) };
    const other = { ...old, name: "Other", repo: "org/other", groups: [groups[2]] };
    for (const wrong of [[], null, ["telegram:-999"], "telegram:-2"]) {
        assert.throws(() => updateSettings(defaults, { libraries: [{ ...shared, groups: wrong }] }, groups));
    }
    const nested = { ...shared, repo: old.repo, docs: "docs/restricted" };
    assert.throws(() => updateSettings(migrated, { libraries: [...migrated.libraries, nested] }, groups), /Overlapping/);
    const config = updateSettings(defaults, { libraries: [...migrated.libraries, shared, other] }, groups);
    t.mock.method(globalThis, "fetch", async url => {
        if (url.startsWith("https://api.github.com/repos/"))
            return Response.json({ sha: "head", tree: [{ type: "blob", path: "docs/start.md", sha: "v1", size: 10 }] });
        assert.ok(url.startsWith("https://raw.githubusercontent.com/"));
        return new Response("# " + url.split("/")[4]);
    });
    assert.deepEqual(await syncWiki(env, config), { total: 3, remaining: 0, failed: 0 });
    const tools = (scope, prefs = config) => {
        const all = groupTools(env, { scope, topic: null }, false, prefs);
        return async (name, args) => JSON.parse((await all.find(x => x.name === name).execute(args)).output[0].text);
    };
    for (const scope of ["1:-2", "1:-3", "2:-3"]) {
        const run = tools(scope);
        const hits = await run("search_wiki", { query: "start" });
        assert.deepEqual(hits.map(p => p.title).sort(), ["global", "shared"]);
        const scoped = await run("search_wiki", { library: "Shared", query: "start" });
        assert.deepEqual(scoped.map(p => p.repo), ["org/shared"]);
        await assert.rejects(run("search_wiki", { library: "Other", query: "start" }), /library/);
        assert.equal((await run("read_wiki", { path: "start", library: "Shared" })).content, "# shared");
        await assert.rejects(run("read_wiki", { path: "start", library: "Other" }), /library/);
        await assert.rejects(run("read_issue", { repo: "org/other", number: 1 }), /repository/);
        await assert.rejects(run("search_issues", { repo: "org/other", query: "start" }), /repository/);
    }
    assert.equal(groupTools(env, { scope: "1:-2", topic: null }, false, { ...config, libraries: [other] }).length, 0);
    const only = tools("1:-4");
    assert.deepEqual((await only("search_wiki", { query: "start" })).map(hit => hit.title).sort(), ["global", "other"]);
    await assert.rejects(only("read_wiki", { path: "start", library: "Shared" }), /library/);
    await syncWiki(env, migrated);
    assert.equal(env.DB.prepare("SELECT count(*) n FROM wiki_docs").first("n"), 1);
});

test("scheduled refresh respects successful manual updates, new sources and unfinished batches", async t => {
    const env = fixture({ DB: database(t) });
    await setup(env.DB);
    let time = 1_800_000_000_000;
    t.mock.method(Date, "now", () => time);
    const lib = { name: "Docs", groups: "all", repo: "org/demo", branch: "main", docs: "", wiki: "https://docs.example.org/" };
    const config = updateSettings(defaults, { libraries: [lib] });
    let checks = 0;
    t.mock.method(globalThis, "fetch", async url => {
        if (!url.startsWith("https://api.github.com/")) return new Response("# Title");
        checks++;
        return Response.json({ sha: "head", tree: Array.from({ length: 17 }, (_, i) => ({
            type: "blob", path: i + ".md", sha: String(i), size: 7,
        })) });
    });
    assert.equal((await syncWiki(env, config, false)).remaining, 1);
    assert.equal((await syncWiki(env, config, false)).remaining, 0);
    assert.equal(checks, 2);
    time += 86400000;
    await syncWiki(env, config, false);
    assert.equal(checks, 2);
    await syncWiki(env, config);
    assert.equal(checks, 3);
    time += 2 * 86400000;
    await syncWiki(env, config, false);
    assert.equal(checks, 3);
    time += 86400000;
    await syncWiki(env, config, false);
    assert.equal(checks, 4);
    await syncWiki(env, { ...config, libraries: [lib, { ...lib, name: "Another", repo: "org/new" }] }, false);
    assert.equal(checks, 5);
});
