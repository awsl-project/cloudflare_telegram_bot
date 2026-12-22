import type { Command } from "../../shared/commands";
import { mask } from "../messages/store";

export function endpoint(value: string) {
    const url = new URL(value);
    const host = url.hostname.replace(/\.$/, "");
    if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        url.hash ||
        !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) ||
        /\.(localhost|local|internal|home|lan|arpa)$/i.test(host)
    )
        throw new Error("Expected a public HTTPS URL");
    return url;
}

export function tokens(path: string) {
    if (!path.startsWith("$") || path.length > 256) throw new Error("Invalid JSONPath");
    const parts: (string | number)[] = [];
    let rest = path.slice(1);
    while (rest) {
        const match = /^(?:\.([\p{L}_][\p{L}\p{N}_]*)|\[(0|[1-9]\d*)\]|\['([^']*)'\]|\["([^"]*)"\])/u.exec(
            rest,
        );
        if (!match || parts.length >= 32) throw new Error("Invalid JSONPath");
        parts.push(match[2] === undefined ? (match[1] ?? match[3] ?? match[4]) : Number(match[2]));
        rest = rest.slice(match[0].length);
    }
    return parts;
}

export async function invoke(command: Command, payload: string) {
    const url = endpoint(command.url);
    const args = command.passArgs ? mask(payload.trim()) : "";
    const method = command.method;
    if (method === "GET" && args) url.searchParams.set("args", args);
    const headers = new Headers(command.headers);
    let body: string | undefined;
    if (method === "POST") {
        headers.set("Content-Type", "application/json");
        body = command.body
            ? JSON.stringify(command.body, (_, value) =>
                  typeof value === "string"
                      ? value.replace(/\{\{(args|command)\}\}/g, (_, key) =>
                            key === "args" ? args : command.command,
                        )
                      : value,
              )
            : JSON.stringify({ command: command.command, args });
        if (body.length > 65536) throw new Error("Request too large");
    }
    const response = await fetch(url, {
        method,
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
        headers,
        body,
    });
    if (!response.ok || !response.body) throw new Error("Webhook failed");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let text = "";
    while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 262144) {
            await reader.cancel();
            throw new Error("Response too large");
        }
        text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    if (command.path) {
        let data = JSON.parse(text);
        for (const key of tokens(command.path)) {
            if (!data || typeof data !== "object" || !Object.hasOwn(data, key)) throw new Error("No match");
            data = data[key];
        }
        if (!["string", "number", "boolean"].includes(typeof data)) throw new Error("Expected scalar");
        text = String(data);
    }
    if (!text.trim()) throw new Error("Empty response");
    return command.reply === "photo" ? endpoint(text.trim()).href : mask(text.trim()).slice(0, 4096);
}
