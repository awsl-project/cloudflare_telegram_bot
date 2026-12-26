import { createMiddleware } from "hono/factory";
import { getSignedCookie, setSignedCookie, deleteCookie } from "hono/cookie";
import { timingSafeEqual, createHash } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { HonoCustomType } from "../type";

const digest = (s: string) => createHash("sha256").update(s).digest();
let accessKeys: { issuer: string; keys: ReturnType<typeof createRemoteJWKSet> } | undefined;

async function verifyAccess(token: string, issuer: string, audience: string) {
    if (accessKeys?.issuer !== issuer) {
        accessKeys = { issuer, keys: createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer)) };
    }
    const { payload } = await jwtVerify(token, accessKeys.keys, {
        issuer,
        audience,
        algorithms: ["RS256"],
        requiredClaims: ["exp"],
    });
    if (payload.type !== "app" || typeof payload.email !== "string") return;
    return payload.email.trim();
}

export const auth = createMiddleware<HonoCustomType>(async (c, next) => {
    c.header("Cache-Control", "no-store");
    const secret = c.env.ADMIN_SECRET?.trim();
    if (!secret) return c.text("Missing admin secret", 503);
    if (c.env.CF_ACCESS_TEAM_DOMAIN !== undefined || c.env.CF_ACCESS_AUD !== undefined) {
        const issuer = c.env.CF_ACCESS_TEAM_DOMAIN?.trim().replace(/\/$/, "");
        const audience = c.env.CF_ACCESS_AUD?.trim();
        if (!issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !audience)
            return c.text("Invalid Cloudflare Access configuration", 503, { "X-Admin-Access": "1" });
        const token = c.req.header("Cf-Access-Jwt-Assertion");
        const email = token && c.req.header("x-admin-ui") === "1" &&
            await verifyAccess(token, issuer, audience).catch(() => undefined);
        if (!email) return c.text("Unauthorized", 401, { "X-Admin-Access": "1" });
        c.set("accessEmail", email);
        return next();
    }
    const header = c.req.header("x-admin-auth")?.trim();
    const valid = header && timingSafeEqual(digest(secret), digest(header));
    const cookie = "bot_session";
    const path = "/admin";
    const expires = Number(await getSignedCookie(c, secret, cookie));
    if (!valid && !(expires > Date.now() && c.req.header("x-admin-ui") === "1"))
        return c.text("Unauthorized", 401);
    if (c.req.method === "POST" && c.req.path === "/admin/login") {
        if (!valid) return c.text("Unauthorized", 401);
        await setSignedCookie(c, cookie, String(Date.now() + 12 * 3600000), secret, {
            path,
            httpOnly: true,
            sameSite: "Strict",
            secure: new URL(c.req.url).protocol === "https:",
            maxAge: 43200,
        });
        return c.json({ ok: true });
    }
    if (c.req.method === "POST" && c.req.path === "/admin/logout") {
        deleteCookie(c, cookie, { path });
        return c.json({ ok: true });
    }
    await next();
});
