import assert from "node:assert/strict";
import test from "node:test";
import { Telegram, TelegramError } from "telegraf";
import { runnerImport } from "vite";
import { database, fixture } from "./d1.mjs";

const {
    module: { admin },
} = await runnerImport("./src/admin/routes.ts");
const {
    module: { setup },
} = await runnerImport("./src/database.ts");

async function consoleFixture(t) {
    const DB = database(t);
    await setup(DB);
    const env = fixture({
        DB,
        ADMIN_SECRET: "test",
        OPENAI_MODEL: "mock-chat",
        TELEGRAM_BOT_TOKENS: "1:test",
        CONTEXT_CHAT_IDS: "-2",
        MODERATION_CHAT_IDS: "-2",
        VERIFY_CHAT_IDS: "-2",
    });
    const get = async (path) => (await admin.request("/" + path, {}, env)).json();
    const post = (path, data) => admin.request("/" + path, { method: "POST", body: JSON.stringify(data) }, env);
    return { DB, get, post };
}

test("audit filters combine group, member, time, event, message and exclusive cursor", async (t) => {
    const { DB, get } = await consoleFixture(t);
    for (const [scope, mid, occurred] of [
        ["1:-2", 8, 100],
        ["1:-2", 8, 101],
        ["1:-3", 8, 100],
        ["1:-2", 9, 100],
    ]) {
        DB.prepare(
            "INSERT INTO audit_events(scope,mid,sender,event,occurred,detail) VALUES(?,?,'751','ai',?,'{}')",
        )
            .bind(scope, mid, occurred)
            .run();
    }
    const path = "audit?group=telegram:-2&sender=751&event=ai&mid=8&since=100";
    assert.deepEqual(
        (await get(path + "&until=101")).map((r) => r.id),
        [1],
    );
    assert.deepEqual(
        (await get(path + "&before=2")).map((r) => r.id),
        [1],
    );
    assert.deepEqual(await get(path + "&scope=2:-2"), []);
});

test("manual classification audits 429 responses across retries without exposing provider errors", async (t) => {
    const { DB, get, post } = await consoleFixture(t);
    DB.prepare("INSERT INTO messages(scope,mid,rev,sender,body,sent) VALUES('1:-2',7,2,'99','hello',unixepoch())").run();
    const m = { scope: "1:-2", mid: 7, rev: 2, enqueue: true };
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
        if (++calls === 2) return Response.json({
            choices: [{ message: { content: JSON.stringify({ kind: "other", reason: "test", confidence: 1 }) } }],
        });
        return new Response("private", { status: 429, headers: { "Retry-After": "60", "X-Error": "private" } });
    });
    assert.equal((await post("messages/classify", m)).status, 200);
    assert.equal((await post("messages/classify", m)).status, 502);
    const rows = await get("audit?event=rate_limited&group=telegram:-2&mid=7");
    assert.deepEqual(rows.map(r => [r.detail.result, r.detail.classification429, r.detail.retryAfterSeconds]),
        [["classification_failed", 2, 60], ["not_flagged", 1, 60]]);
    assert.ok(!JSON.stringify(rows).includes("private"));
    assert.deepEqual(await get("audit?event=compaction_failed"), []);
    DB.prepare("INSERT INTO audit_events(scope,mid,sender,event,occurred,detail) VALUES('1:-2',8,'99','ai',unixepoch(),?)")
        .bind(JSON.stringify({ rateLimitCount: 1, compaction429: 1, compactionFailure: "overflow" })).run();
    const failures = await get("audit?event=compaction_failed&sender=99");
    assert.deepEqual(failures.map(r => r.mid), [8]);
    assert.deepEqual(await get("audit?event=rate_limited&mid=8"), failures);
});

test("manual classification rejects stale revisions and queues a flagged message only once", async (t) => {
    const { DB, get, post } = await consoleFixture(t);
    const m = { scope: "1:-2", mid: 7, rev: 2, enqueue: true };
    DB.prepare(
        "INSERT INTO messages(scope,mid,rev,sender,body,sent) VALUES('1:-2',7,2,'-99','sale',unixepoch())",
    ).run();
    t.mock.method(globalThis, "fetch", async () =>
        Response.json({
            choices: [
                {
                    message: {
                        content: JSON.stringify({
                            kind: "ad",
                            reason: "sale",
                            evidence: "sale",
                            confidence: 0.81,
                        }),
                    },
                },
            ],
        }),
    );
    assert.equal((await post("messages/classify", { ...m, enqueue: false })).status, 400);
    assert.equal((await post("messages/classify", { ...m, rev: 1 })).status, 409);
    assert.equal((await (await post("messages/classify", m)).json()).queued, true);
    assert.equal((await post("messages/classify", m)).status, 409);
    assert.equal((await get("audit?event=ai&mid=7"))[1].detail.manual, true);
    assert.deepEqual(await get("list/reviews?state=priority"), []);
    DB.prepare(
        `INSERT INTO reviews(id,scope,mid,rev,sender,confidence,created) VALUES
        ('a','1:-2',8,2,'-99',0.8,unixepoch()), ('b','1:-3',9,2,'-99',0.8,unixepoch()),
        ('c','1:-2',10,2,'-98',0.9,unixepoch())`,
    ).run();
    assert.deepEqual(
        (await get("list/reviews?state=priority")).map((r) => r.mid),
        [8, 7, 10],
    );
    assert.deepEqual(
        (await get("list/reviews?state=pending")).map((r) => r.mid),
        [8, 7, 10, 9],
    );
});

test("timeout requires a matching overdue challenge and a still muted member, and only removes temporarily", async (t) => {
    const { DB, get, post } = await consoleFixture(t);
    DB.prepare("INSERT INTO verifications VALUES(1,-2,3,1,1,'private','pending',7,unixepoch())").run();
    let muted = false,
        bans = 0;
    t.mock.method(Telegram.prototype, "callApi", async (method, args) => {
        if (method === "getChatMember")
            return {
                user: { id: 3 },
                status: muted ? "restricted" : "member",
                until_date: 0,
                is_member: true,
                can_send_messages: false,
            };
        assert.equal(method, "banChatMember");
        assert.ok(args.until_date > Date.now() / 1000 + 240 && args.until_date <= Date.now() / 1000 + 300);
        bans++;
        return true;
    });
    const remove = (mid = 7) => post("verification/timeout", { scope: "1:-2", user: 3, mid });
    DB.prepare("UPDATE verifications SET updated_at=unixepoch()-301").run();
    assert.equal((await remove()).status, 409);
    muted = true;
    assert.equal((await remove(6)).status, 409);
    DB.prepare("UPDATE verifications SET updated_at=unixepoch()").run();
    assert.equal((await remove()).status, 409);
    DB.prepare("UPDATE verifications SET updated_at=unixepoch()-301").run();
    assert.equal((await get("list/verification?state=overdue")).length, 1);
    assert.equal((await remove()).status, 200);
    assert.equal((await remove()).status, 409);
    assert.equal(bans, 1);
    assert.equal((await get("audit"))[0].detail.result, "timeout_removed");
});

test("legacy membership links resolve to known platform IDs only within the same group", async (t) => {
    const {
        module: { syncMembers },
    } = await runnerImport("./src/admin/actors.ts");
    const {
        module: { legacySender },
    } = await runnerImport("./src/messages/actor.ts");
    const DB = database(t);
    const env = fixture({ DB, ADMIN_SECRET: "test", TELEGRAM_BOT_TOKENS: "1:test", VERIFY_CHAT_IDS: "-2" });
    await setup(DB);
    const old = legacySender(env, "1:-2", 123);
    DB.prepare("INSERT INTO verifications VALUES(1,-2,123,1,1,'private','verified',7,unixepoch())").run();
    DB.prepare(
        "INSERT INTO audit_events(scope,mid,sender,event,occurred,detail) VALUES('1:-2',1,?,'membership',1,?)",
    )
        .bind(old, JSON.stringify({ actorAlias: legacySender(env, "1:-2", 456) }))
        .run();
    DB.prepare("INSERT INTO messages(scope,mid,sender) VALUES('1:-2',1,?),('1:-3',2,?)").bind(old, old).run();
    t.mock.method(Telegram.prototype, "callApi", async (method) => {
        if (method === "getChatAdministrators") return [{ user: { id: 456, first_name: "Operator" } }];
        assert.equal(method, "getChatMember");
        return { user: { id: 123, first_name: "Alex", username: "alex_1" } };
    });
    await syncMembers(env);
    await syncMembers(env);
    assert.equal(DB.prepare("SELECT sender FROM messages WHERE mid=1").first("sender"), "123");
    assert.equal(DB.prepare("SELECT sender FROM messages WHERE mid=2").first("sender"), old);
    const events = await (await admin.request("/audit?member=@alex_1", {}, env)).json();
    assert.equal(events[0].operator.name, "Operator");
    assert.equal(events[0].sender, "123");
    assert.doesNotMatch(JSON.stringify(events), /U-|actorAlias/);
});

test("missing names are checked once against the matching private profile and same-group review", async (t) => {
    const { module: { syncMembers } } = await runnerImport("./src/admin/actors.ts");
    const DB = database(t);
    const env = fixture({ DB, TELEGRAM_BOT_TOKENS: "1:test", VERIFY_CHAT_IDS: "-2" });
    await setup(DB);
    for (const id of ["123", "124", "125"]) {
        DB.prepare("INSERT INTO member_profiles VALUES('1:-2',?,?,unixepoch())").bind(id, JSON.stringify({ id })).run();
    }
    DB.prepare("INSERT INTO reviews(id,scope,user_id,actor,created) VALUES('r','1:-2',124,?,unixepoch())")
        .bind(JSON.stringify({ id: "124", name: "Sam" })).run();
    const calls = t.mock.method(Telegram.prototype, "callApi", async (method, args) => {
        if (method === "getChatMember") return { status: "left", user: { id: args.user_id, first_name: "" } };
        assert.equal(method, "getChat");
        if (args.chat_id === 125) throw new TelegramError({ error_code: 400, description: "Bad Request: chat not found" });
        return { type: "private", id: 123, first_name: "Alex" };
    });
    await syncMembers(env);
    await syncMembers(env);
    assert.equal(calls.mock.callCount(), 6);
    const read = id => JSON.parse(DB.prepare("SELECT identity FROM member_profiles WHERE id=?").bind(id).first("identity"));
    assert.equal(read("123").name, "Alex");
    assert.equal(read("124").name, "Sam");
    assert.deepEqual(read("125"), { id: "125", lookup: "empty_left:chat_not_found" });
});
