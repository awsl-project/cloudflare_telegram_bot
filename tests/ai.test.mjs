import assert from "node:assert/strict";
import test from "node:test";
import { runnerImport } from "vite";
import { database, fixture } from "./d1.mjs";

const { module: { answer } } = await runnerImport("./src/agent/session.ts");
const { module: { setup } } = await runnerImport("./src/database.ts");
const { module: { defaults } } = await runnerImport("./src/settings.ts");
const { module: { classify } } = await runnerImport("./src/moderation/index.ts");

const text = "Test reply";
const output = { type: "message", id: "msg_1", role: "assistant", content: [{ type: "output_text", text }] };
const streams = {
    chat: [{ choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: "stop" }] }],
    responses: [
        { type: "response.created", response: { id: "resp_1" } },
        { type: "response.output_item.added", item: { ...output, content: [] } },
        { type: "response.content_part.added", part: { type: "output_text", text: "" } },
        { type: "response.output_text.delta", delta: text },
        { type: "response.output_item.done", item: output },
        { type: "response.completed", response: { id: "resp_1", status: "completed", output: [output] } },
    ],
    messages: [
        { type: "message_start", message: { id: "msg_1", role: "assistant", content: [], usage: { input_tokens: 1, output_tokens: 0 } } },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } },
        { type: "message_stop" },
    ],
};

test("Pi deduplicates lookups by target and reserves the last round for an answer", async (t) => {
    const DB = database(t);
    await setup(DB);
    const env = fixture({ DB, OPENAI_API_URL: "https://example.org", OPENAI_API_KEY: "fixture" });
    let calls = 0;
    t.mock.method(globalThis, "fetch", async (url, init) => {
        const { tool_choice, messages } = await new Request(url, init).json();
        const results = messages.filter(m => m.role === "tool");
        if (results.length) {
            assert.equal(results.filter(r => r.content === "[]").length, 2);
            assert.equal(results.filter(r => r.content.includes("Already requested")).length, results.length - 2);
        }
        const targets = ++calls === 1
            ? [{ query: "post" }, { query: "posts" }, { query: "post", sender: "other" }]
            : [{ query: "post" }];
        const tool_calls = targets.map((args, index) => ({
            index, id: "call_" + calls + "_" + index, type: "function",
            function: { name: "search_messages", arguments: JSON.stringify(args) },
        }));
        const chunk = tool_choice === "none" ? streams.chat[0] : {
            choices: [{ index: 0, delta: { role: "assistant", tool_calls }, finish_reason: "tool_calls" }],
        };
        return new Response("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n", {
            headers: { "Content-Type": "text/event-stream" },
        });
    });
    const m = { scope: "1:-2", sender: "3", mid: 2, body: "hello?", reply: null, topic: null, sent: 5 };
    const trace = {};
    assert.equal(await answer(env, m, defaults, true, true, undefined, trace), text);
    assert.equal(calls, 6);
    assert.equal(trace.toolCalls, 7);
});

test("automatic silence terminates without publishing accompanying text or legacy markers", async (t) => {
    const DB = database(t);
    await setup(DB);
    const env = fixture({ DB, OPENAI_API_URL: "https://example.org", OPENAI_API_KEY: "fixture" });
    let calls = 0;
    t.mock.method(globalThis, "fetch", async (url, init) => {
        const { tools } = await new Request(url, init).json();
        const silent = tools.find(tool => tool.function.name === "stay_silent");
        calls++;
        assert.equal(!!silent, calls === 1);
        const delta = calls === 1
            ? { role: "assistant", content: "internal", tool_calls: [
                { index: 0, id: "silent", type: "function", function: { name: silent.function.name, arguments: "{}" } },
            ] }
            : { role: "assistant", content: "decision [SKIP] reason" };
        const chunk = { choices: [{ index: 0, delta, finish_reason: silent ? "tool_calls" : "stop" }] };
        return new Response("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n", {
            headers: { "Content-Type": "text/event-stream" },
        });
    });
    const m = { scope: "1:-2", sender: "3", mid: 2, body: "hello?", reply: null, topic: null, sent: 5 };
    assert.equal(await answer(env, m, defaults, false, false), "");
    assert.equal(calls, 1);
    assert.equal(await answer(env, m, defaults, true, true), "");
    assert.equal(calls, 2);
});

function streamReply(protocol) {
    const chunks = streams[protocol].map(e => (e.type ? "event: " + e.type + "\n" : "") + "data: " + JSON.stringify(e) + "\n\n");
    return new Response(chunks.join(""), { headers: { "Content-Type": "text/event-stream" } });
}

test("Pi records a failed compaction even when the model only reports a generic failure", async (t) => {
    const DB = database(t);
    await setup(DB);
    const env = fixture({ DB, OPENAI_API_URL: "https://example.org", OPENAI_API_KEY: "fixture" });
    const m = { scope: "1:-2", sender: "3", mid: 2, body: "hello?", reply: null, topic: null, sent: 5 };
    const tool = { index: 0, id: "call", type: "function", function: { name: "search_messages", arguments: "{}" } };
    const delta = { role: "assistant", content: "a".repeat(110000), tool_calls: [tool] };
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
        if (++calls > 1) return new Response("private", { status: 429, headers: { "Retry-After": "7" } });
        const chunk = {
            choices: [{ index: 0, delta, finish_reason: "tool_calls" }],
            usage: { prompt_tokens: 28000, completion_tokens: 40, total_tokens: 28040 },
        };
        return new Response("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n", {
            headers: { "Content-Type": "text/event-stream" },
        });
    });
    const trace = {};
    await assert.rejects(answer(env, m, defaults, true, true, undefined, trace), /No answer/);
    assert.equal(trace.piFailure, "model_error");
    assert.equal(trace.compactionFailure, "threshold");
    assert.equal(trace.compactionStatus, 429);
    assert.equal(trace.compaction429, 2);
    assert.equal(trace.rateLimitCount, 2);
    assert.equal(trace.answer429, undefined);
    assert.ok(!JSON.stringify(trace).includes("private"));
});

for (const protocol of Object.keys(streams)) {
    test(protocol + " reports a 429 even if Pi retries successfully", async (t) => {
        const DB = database(t);
        await setup(DB);
        const env = fixture({ DB, OPENAI_API_URL: "https://example.org", OPENAI_API_KEY: "fixture" });
        env.config.ai.protocol = protocol;
        let calls = 0;
        t.mock.method(globalThis, "fetch", async () => {
            if (++calls === 1) return Response.json({ error: { message: "private" } }, { status: 429 });
            return streamReply(protocol);
        });
        const m = { scope: "1:-2", sender: "3", mid: 2, body: "hello?", reply: null, topic: null, sent: 5 };
        const trace = {};
        assert.equal(await answer(env, m, defaults, true, true, undefined, trace), text);
        assert.equal(trace.answer429, 1);
        assert.equal(trace.rateLimitCount, 1);
        assert.equal(trace.compactionFailure, undefined);
    });

    test(protocol + " sends native classification and streaming Pi requests", async (t) => {
        const DB = database(t);
        await setup(DB);
        const env = fixture({ DB, ADMIN_SECRET: "test", OPENAI_API_URL: "https://example.org/ai/", OPENAI_API_KEY: "fixture" });
        const chat = protocol === "chat", messages = protocol === "messages";
        Object.assign(env.config.ai, { protocol, classificationFormat: "json_schema", model: messages ? "claude-sonnet-4-6" : "gpt-6-luna",
            ...(chat ? { temperature: 0 } : { effort: "low" }) });
        const seen = [];
        t.mock.method(globalThis, "fetch", async (url, init) => {
            const req = new Request(url, init);
            const body = await req.json();
            seen.push({ req, body });
            if (body.stream) return streamReply(protocol);
            const value = JSON.stringify({ kind: "question", confidence: 0.9, reason: "test", evidence: "" });
            if (chat) return Response.json({ choices: [{ message: { content: value } }] });
            if (messages) return Response.json({ content: [{ type: "thinking" }, { type: "text", text: value }] });
            return Response.json({ output: [{ type: "reasoning" }, { ...output, content: [{ type: "output_text", text: value }] }] });
        });
        const m = { scope: "1:-2", sender: "3", mid: 2, body: "hello?", reply: null, topic: null, sent: 5 };
        assert.equal((await classify(env, m.body, defaults)).kind, "question");
        assert.equal(await answer(env, m, defaults, true, true), text);
        assert.equal(seen.length, 2);
        assert.ok(seen[1].body.tools.length);
        for (const { req, body } of seen) {
            assert.equal(new URL(req.url).pathname, "/ai/v1/" + (chat ? "chat/completions" : protocol));
            assert.equal(req.headers.get("authorization"), messages ? null : "Bearer fixture");
            assert.equal(req.headers.get("x-api-key"), messages ? "fixture" : null);
            assert.equal(body.temperature, chat ? 0 : undefined);
            assert.equal(body.reasoning_effort, chat ? "none" : undefined);
            assert.equal(body.reasoning?.effort, protocol === "responses" ? "low" : undefined);
            assert.equal(body.output_config?.effort, messages ? "low" : undefined);
            const format = messages ? body.output_config?.format : chat ? body.response_format : body.text?.format;
            if (body.stream) assert.equal(format, undefined);
            else {
                assert.equal(format.type, "json_schema");
                const spec = chat ? format.json_schema : format;
                if (!messages) assert.equal(spec.strict, true);
                assert.deepEqual(spec.schema.required, ["kind", "confidence", "reason", "evidence"]);
                assert.equal(spec.schema.additionalProperties, false);
            }
            if (messages) assert.ok(req.headers.has("anthropic-version") && body.system && body.max_tokens > 0);
            if (protocol === "responses") assert.ok(body.input && body.store === false && !body.messages);
        }
    });
}
