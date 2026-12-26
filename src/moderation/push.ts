import { settings } from "../settings";
import { generateRequestDetails, type PushSubscription } from "web-push";
import type { Bindings } from "../type";

export function vapid(env: Bindings) {
    if (!env.config.push.keys || !env.config.push.subject) return;
    let keys: { privateKey: string; publicKey: string };
    try {
        keys = JSON.parse(env.config.push.keys);
    } catch {
        return;
    }
    if (!/^[\w-]{87}$/.test(keys?.publicKey) || !/^[\w-]{43}$/.test(keys?.privateKey)) return;
    return { subject: env.config.push.subject, publicKey: keys.publicKey, privateKey: keys.privateKey };
}

export function validSubscription(s: PushSubscription) {
    if (typeof s?.endpoint !== "string" || s.endpoint.length > 2048 || !URL.canParse(s.endpoint))
        return false;
    const url = new URL(s.endpoint);
    const allowed =
        /^(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/;
    return (
        url.protocol === "https:" &&
        !url.port &&
        !url.username &&
        !url.password &&
        allowed.test(url.hostname) &&
        /^[\w-]{87}$/.test(s.keys?.p256dh) &&
        /^[\w-]{22}$/.test(s.keys?.auth)
    );
}

export async function notify(env: Bindings, review?: string, device?: string) {
    const keys = vapid(env);
    if (!keys) return 0;
    const { results } = await env.DB.prepare(`SELECT id,json_remove(data,'$.muted') AS data FROM subscriptions
        WHERE (?1 IS NULL OR id=?1) AND NOT EXISTS (
          SELECT 1 FROM reviews r, json_each(subscriptions.data,'$.muted') m
          WHERE r.id=?2 AND substr(r.scope,1,instr(r.scope,':')-1)=m.key AND m.value=1)`)
        .bind(device ?? null, review ?? null)
        .all<{ id: string; data: string }>();
    const copy = review && (await settings(env.DB));
    const payload = JSON.stringify(copy ? { review, title: copy.pushTitle, body: copy.pushBody } : {});
    const sent = await Promise.allSettled(
        results.map(async (row) => {
            const sub = JSON.parse(row.data);
            if (!validSubscription(sub)) return false;
            const req = generateRequestDetails(sub, payload, { vapidDetails: keys, TTL: 3600 });
            const headers = new Headers(req.headers as Record<string, string>);
            headers.delete("content-length");
            const res = await fetch(req.endpoint, {
                method: "POST",
                headers,
                body: new Uint8Array(req.body!),
                redirect: "manual",
                signal: AbortSignal.timeout(7000),
            });
            if ([404, 410].includes(res.status))
                await env.DB.prepare("DELETE FROM subscriptions WHERE id=?").bind(row.id).run();
            return res.ok;
        }),
    );
    return sent.filter((s) => s.status === "fulfilled" && s.value).length;
}
