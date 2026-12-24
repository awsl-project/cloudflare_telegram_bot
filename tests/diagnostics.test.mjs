import assert from "node:assert/strict";
import test from "node:test";
import { Hono } from "hono";
import { Telegram, TelegramError } from "telegraf";
import { runnerImport } from "vite";
import { database } from "./d1.mjs";

const { module: { admin } } = await runnerImport("./src/admin/routes.ts");
const { module: { auth } } = await runnerImport("./src/admin/auth.ts");
const { module: { initVerification } } = await runnerImport("./src/verification.ts");

test("diagnostics compare Telegram permissions with scoped verification records without changing them", async (t) => {
    const env = { DB: database(t), ADMIN_SECRET: "test", TELEGRAM_BOT_TOKENS: "1:test", VERIFY_CHAT_IDS: "-5" };
    await initVerification(env.DB);
    for (let i = 0; i < 19; i++) {
        env.DB.prepare("INSERT INTO verifications VALUES(?,?,?,1,1,'private',?,NULL,1)")
            .bind(i === 0 ? 2 : 1, i === 1 ? -6 : -5, 12345000 + i, i === 3 ? "pending" : "verified").run();
    }
    const states = [
        { status: "member" },
        { status: "restricted", is_member: true, can_send_messages: false, until_date: 0 },
        { status: "restricted", is_member: true, can_send_messages: true, until_date: 123 },
        { status: "restricted", is_member: false, can_send_messages: false, until_date: 0 },
        { status: "left" }, { status: "kicked", until_date: 0 }, { status: "administrator" },
    ];
    let defaults = false;
    const seen = [];
    t.mock.method(Telegram.prototype, "callApi", async (method, args) => {
        assert.equal(args.chat_id, -5);
        if (method === "getChat") return {
            id: -5, type: "supergroup", permissions: { can_send_messages: defaults }, slow_mode_delay: 30,
        };
        if (method === "getChatMembersCount") return 200;
        assert.equal(method, "getChatMember");
        seen.push(args.user_id);
        if (args.user_id === 12345009) throw new Error("unavailable");
        if (args.user_id === 12345010)
            throw new TelegramError({ error_code: 400, description: "Bad Request: USER_DEACTIVATED" });
        if (args.user_id === 12345011)
            throw new TelegramError({ error_code: 400, description: "private 12345011" });
        return { user: { id: args.user_id }, ...(states[args.user_id - 12345002] ?? states[0]) };
    });
    const app = new Hono().use("/admin/*", auth).route("/admin", admin);
    const request = (query, secret = "test") => app.request("/admin/diagnostics?scope=" + query,
        { headers: { "x-admin-auth": secret } }, env);
    assert.equal((await request("1:-5", "wrong")).status, 401);
    assert.equal((await request("1:-6")).status, 403);
    assert.equal((await request("1:-5&after=-1")).status, 400);
    assert.equal(seen.length, 0);
    const first = await (await request("1:-5")).json();
    assert.equal(first.members.length, 16);
    assert.equal(first.memberCount, 200);
    assert.equal(first.slowModeSeconds, 30);
    assert.equal(first.defaultCanSend, false);
    assert.doesNotMatch(JSON.stringify(first), /123450|private/);
    assert.deepEqual(first.members.slice(0, 8).map(m => m.canSend), [false, false, true, null, null, null, true, null]);
    assert.equal(first.members[1].verification, "pending");
    assert.equal(first.members[3].inGroup, false);
    assert.equal(first.members[5].until, 0);
    assert.equal(first.members[7].status, "unknown");
    assert.equal(first.members[7].reason, "request_failed");
    assert.equal(first.members[8].reason, "user_deactivated");
    assert.equal(first.members[9].reason, "telegram_error");
    defaults = true;
    const last = await (await request("1:-5&after=" + first.next)).json();
    assert.equal(last.next, null);
    assert.equal(last.members.length, 1);
    assert.equal(last.members[0].canSend, true);
    assert.deepEqual(seen, Array.from({ length: 17 }, (_, i) => 12345002 + i));
});
