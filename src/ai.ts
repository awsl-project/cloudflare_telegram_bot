import type { ProviderResponse } from "@earendil-works/pi-ai";
import { createModels, createProvider } from "@earendil-works/pi-ai/models";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
import { protocols } from "../shared/ai";
import type { Configuration } from "./type";

type AI = Configuration["ai"];
const providers = {
    chat: { api: "openai-completions", create: openAICompletionsApi },
    responses: { api: "openai-responses", create: openAIResponsesApi },
    messages: { api: "anthropic-messages", create: anthropicMessagesApi },
} as const;

function parameters({ protocol = "chat", model, temperature, effort }: AI, structured = false) {
    if (protocol === "messages") {
        if (!effort && !structured) return {};
        const format = structured ? { type: "json_schema", schema } : undefined;
        return { output_config: { effort, format } };
    }
    const options = temperature === undefined ? {} : { temperature };
    if (protocol === "chat" && model === "gpt-6-luna") effort = "none";
    if (!effort) return options;
    return protocol === "responses" ? { ...options, reasoning: { effort } } : { ...options, reasoning_effort: effort };
}

export type AITrace = Record<string, string | number | null>;

export function rateLimited(trace: AITrace, stage: "classification" | "answer" | "compaction", retryAfter?: string | null) {
    const key = stage + "429";
    trace[key] = Number(trace[key] ?? 0) + 1;
    trace.rateLimitCount = Number(trace.rateLimitCount ?? 0) + 1;
    if (retryAfter && /^\d+$/.test(retryAfter) && Number.isSafeInteger(+retryAfter))
        trace.retryAfterSeconds = +retryAfter;
}

export function piModels(ai: AI, onResponse: (response: ProviderResponse) => void) {
    const { protocol = "chat", model: id } = ai;
    const provider = providers[protocol];
    const baseUrl = ai.url.replace(/\/+$/, "") + (protocol === "messages" ? "" : "/v1");
    const models = createModels();
    const api = provider.create();
    models.setProvider(createProvider({
        id: "chat",
        name: protocols[protocol].label,
        baseUrl,
        auth: { apiKey: { name: "chat", resolve: async () => ({ auth: { apiKey: ai.key } }) } },
        api: {
            ...api,
            streamSimple: (model, context, options) => api.streamSimple(model, context, { ...options, onResponse }),
        },
        models: [{
            id, name: id, provider: "chat", api: provider.api, baseUrl, reasoning: false,
            input: ["text"], contextWindow: 32_768, maxTokens: 2048,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        }],
    }));
    return models;
}

export function providerRequest(ai: AI, payload: unknown, final = false) {
    const choice = final ? { tool_choice: ai.protocol === "messages" ? { type: "none" } : "none" } : {};
    return { payload: { ...(payload as object), ...parameters(ai), ...choice } };
}

const schema = {
    type: "object",
    properties: {
        kind: { type: "string", enum: ["ad", "scam", "question", "other"] },
        confidence: { type: "number", description: "Probability between 0 and 1 inclusive" },
        reason: { type: "string" },
        evidence: { type: "string", description: "Exact quote for ad or scam, otherwise empty" },
    },
    required: ["kind", "confidence", "reason", "evidence"],
    additionalProperties: false,
};

export async function classificationText(ai: AI, system: string, input: string, trace: AITrace) {
    const { protocol = "chat", model, key } = ai;
    const strict = ai.classificationFormat === "json_schema";
    const headers = new Headers({ "Content-Type": "application/json" });
    const user = { role: "user", content: input };
    const options = parameters(ai, strict);
    let body;
    if (protocol === "messages") {
        headers.set("x-api-key", key);
        headers.set("anthropic-version", "2023-06-01");
        body = { system, max_tokens: 1024, messages: [user], ...options };
    } else {
        headers.set("Authorization", "Bearer " + key);
        const messages = [{ role: "system", content: system }, user];
        const spec = { name: "classification", strict: true, schema };
        const json = { type: "json_object" };
        if (protocol === "responses") {
            const format = strict ? { type: "json_schema", ...spec } : json;
            body = { input: messages, store: false, text: { format }, ...options };
        } else {
            const response_format = strict ? { type: "json_schema", json_schema: spec } : json;
            body = { messages, response_format, ...options };
        }
    }
    const res = await fetch(ai.url.replace(/\/+$/, "") + protocols[protocol].path, {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(12000), headers,
        body: JSON.stringify({ model, ...body }),
    });
    if (res.status === 429) rateLimited(trace, "classification", res.headers.get("retry-after"));
    if (!res.ok) throw new Error("Classification unavailable");
    if (protocol === "chat") {
        const data = await res.json<{ choices: { message: { content: string } }[] }>();
        return data.choices[0].message.content;
    }
    type Block = { type: string; text: string };
    if (protocol === "messages") {
        const data = await res.json<{ content: Block[] }>();
        return data.content.filter(b => b.type === "text").map(b => b.text).join("");
    }
    const data = await res.json<{ output: { type: string; content: Block[] }[] }>();
    return data.output.filter(o => o.type === "message").flatMap(o => o.content)
        .filter(b => b.type === "output_text").map(b => b.text).join("");
}
