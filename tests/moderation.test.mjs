import { fixture } from "./d1.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { Telegram } from "telegraf";
import { runnerImport } from "vite";

const { module: moderation } = await runnerImport("./src/admin/moderation.ts");
const { module: store } = await runnerImport("./src/messages/store.ts");

async function run(t, statuses, failDelete = false) {
    const calls = [], events = [];
    const env = fixture({
        ADMIN_SECRET: "test",
        TELEGRAM_BOT_TOKENS: "1:mock",
        MODERATION_CHAT_IDS: "-2",
        DB: {
            prepare() {
                return {
                    bind(...values) { this.values = values; return this; },
                    first() { return JSON.stringify({ rules: { switches: { moderate: true } }, groups: {} }); },
                    run() {
                        const [, , , , event, detail] = this.values;
                        const { result, accepted } = JSON.parse(detail);
                        events.push([event, result ?? accepted]);
                    },
                    all() { return { results: [{ mid: 10, rev: 1 }] }; },
                };
            },
            batch() { calls.push("commit"); },
        },
    });
    const review = { scope: "1:-2", user_id: 3, mid: 11, rev: 2, sender: store.sender(env, "1:-2", 3) };
    t.mock.method(Telegram.prototype, "callApi", async (method, args) => {
        calls.push(method);
        assert.equal(args.chat_id, -2);
        if (method === "getChatMember") {
            return { user: { id: 3, is_bot: false }, status: statuses.shift(), until_date: 0 };
        }
        if (method === "banChatMember") {
            assert.equal(args.user_id, 3);
            assert.equal(args.until_date, 0);
            assert.equal(args.revoke_messages, true);
            return true;
        }
        assert.equal(method, "deleteMessages");
        assert.deepEqual(args.message_ids, [10, 11]);
        return !failDelete;
    });
    const { version } = await moderation.selection(env.DB, review);
    const status = await moderation.remove(env, review, version, true);
    return { calls, status, events };
}

test("confirm a permanent ban and explicitly delete the selected messages before marking them deleted", async (t) => {
    assert.deepEqual(await run(t, ["member", "kicked"]), {
        calls: ["getChatMember", "banChatMember", "getChatMember", "deleteMessages", "commit"],
        events: [["ban", "confirmed"], ["delete", true]],
        status: 200,
    });
});

test("a successful ban request alone does not confirm removal", async (t) => {
    assert.deepEqual(await run(t, ["member", "member"]), {
        calls: ["getChatMember", "banChatMember", "getChatMember"],
        events: [["ban", "unconfirmed"]],
        status: 502,
    });
});

test("retry deletion for an already banned sender and keep failed deletions pending", async (t) => {
    assert.deepEqual(await run(t, ["kicked"], true), {
        calls: ["getChatMember", "deleteMessages"],
        events: [["ban", "already_banned"], ["delete", false]],
        status: 502,
    });
});
