import assert from "node:assert/strict";
import test from "node:test";
import { Telegram } from "telegraf";
import { runnerImport } from "vite";
import { database, fixture } from "./d1.mjs";

const { module: { admin } } = await runnerImport("./src/admin/routes.ts");
const { module: { setup, cleanup } } = await runnerImport("./src/database.ts");
const { module: { syncGroupTitles } } = await runnerImport("./src/groups.ts");
const { module: { newTelegramBot } } = await runnerImport("./src/telegram.ts");
const { module: { report } } = await runnerImport("./src/moderation/index.ts");

test("member identities, Telegram titles and custom nicknames stay scoped to the console", async (t) => {
    const DB = database(t);
    const jobs = [];
    const env = fixture({
        DB, ADMIN_SECRET: "test", TELEGRAM_BOT_TOKENS: "1:test",
        CONTEXT_CHAT_IDS: "-2", MODERATION_CHAT_IDS: "-2",
        AGENT: { getByName: () => ({ enqueue: m => jobs.push(m) }) },
    });
    await setup(DB);
    DB.prepare("ALTER TABLE reviews DROP COLUMN actor").run();
    const request = async (path, method = "GET", data) =>
        (await admin.request("/" + path, { method, body: JSON.stringify(data) }, env)).json();
    const bot = newTelegramBot(env, env.TELEGRAM_BOT_TOKENS);
    bot.botInfo = { id: 1, username: "demo_bot", is_bot: true, first_name: "Test" };
    const chat = { id: -2, type: "supergroup", title: "旧群名" };
    for (const mid of [1, 2]) {
        await bot.handleUpdate({ update_id: mid, message: {
            message_id: mid, chat, date: Math.floor(Date.now() / 1000), text: "广告",
            from: { id: 1234567890, first_name: "小明", last_name: "张", is_bot: false },
            sender_chat: mid === 2 ? chat : undefined,
        } });
        await report(env, jobs.at(-1), { kind: "ad", confidence: 0.93, reason: "广告" });
    }
    const setName = nickname => request("groups/nickname", "PUT", { platform: "telegram", id: "-2", nickname });
    await setName("自定义");
    t.mock.method(Telegram.prototype, "callApi", async method => {
        if (method === "getChat") return { ...chat, title: "当前群名" };
        assert.equal(method, "getChatMember");
        return { user: { id: 1234567890, first_name: "新名字" } };
    });
    assert.equal((await syncGroupTitles(env, false)).updated, 1);
    assert.equal((await syncGroupTitles(env, false)).updated, 0);
    assert.equal((await request("groups/sync", "POST")).updated, 1);
    const [anon, user] = await request("list/reviews?state=pending");
    assert.equal(user.nickname, "自定义");
    assert.deepEqual(user.actor, { id: "1234567890", name: "小明 张" });
    assert.deepEqual(anon.actor, { id: "-2", name: "旧群名" });
    assert.equal((await request("reviews/" + anon.id)).removal.canBan, false);
    await setName("");
    const path = "reviews/" + user.id;
    assert.equal((await request(path)).nickname, "当前群名");
    assert.equal((await request("list/reviews?q=小明")).length, 1);
    DB.prepare("DELETE FROM member_profiles WHERE id='1234567890'").run();
    DB.prepare("UPDATE reviews SET actor=NULL WHERE id=?").bind(user.id).run();
    assert.deepEqual((await request(path)).actor, { id: "1234567890", name: "新名字" });
    await request(path, "POST", { action: "ignored" });
    for (const url of [path, "list/reviews?state=ignored", "list/messages", "audit"]) {
        const data = JSON.stringify(await request(url));
        assert.match(data,/新名字/);
        assert.match(data,/1234567890/);
        assert.doesNotMatch(data,/user_id|U-|Chat-/);
    }
    DB.prepare("UPDATE reviews SET created=unixepoch()-86401").run();
    assert.doesNotMatch(JSON.stringify(await request("list/reviews")), /user_id/);
    await cleanup(env);
    assert.equal(DB.prepare("SELECT count(*) n FROM reviews WHERE actor IS NOT NULL OR user_id IS NOT NULL").first("n"), 0);
});
