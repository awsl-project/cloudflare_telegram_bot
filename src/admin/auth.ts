import { createMiddleware } from "hono/factory";
import { getSignedCookie, setSignedCookie, deleteCookie } from "hono/cookie";
import { timingSafeEqual, createHash } from "node:crypto";
import type { HonoCustomType } from "../type";

const digest = (s: string) => createHash("sha256").update(s).digest();

export const auth = createMiddleware<HonoCustomType>(async (c, next) => {
    c.header("Cache-Control", "no-store");
    const secret = c.env.ADMIN_SECRET?.trim();
    if (!secret) return c.text("Missing admin secret", 503);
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
