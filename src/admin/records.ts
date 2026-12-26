import { ensureMembers } from "../messages/actor";
import { reviewActors, type StoredActor } from "./actors";
import { ensureActorColumn } from "../database";
import { discordId, discordMessageKey, isDiscordBot } from "../../shared/groups";
import { groupKeySql, nicknameSql } from "../groups";
import { Hono } from "hono";
import type { Item } from "../../shared/admin";
import type { HonoCustomType } from "../type";

export const records = new Hono<HonoCustomType>();

records.get("/list/:kind", async (c) => {
    const kind = c.req.param("kind");
    const state = c.req.query("state");
    const priority = kind === "reviews" && (state === "pending" || state === "priority");
    const queries: Record<string, string> = {
        reviews: `SELECT id,scope,title,mid,sender,risk,user_id,actor,(SELECT topic FROM messages m WHERE m.scope=reviews.scope AND m.mid=reviews.mid) AS topic,confidence,rescored_kind,created AS sent,
            ${priority ? "count(*) OVER (PARTITION BY scope,sender) AS repeats," : ""}
            CASE WHEN created>unixepoch()-86400 THEN body END AS body,
            CASE WHEN created>unixepoch()-86400 THEN reason END AS reason,
            CASE WHEN status='pending' AND created<=unixepoch()-86400 THEN 'expired' ELSE status END AS state FROM reviews WHERE scope NOT LIKE 'discord:%'
            ${priority ? "AND status='pending' AND created>unixepoch()-86400" : ""}`,
        messages: `SELECT m.scope,m.mid,m.title,m.sender,m.body,m.sent,m.rev,m.reply,m.topic, CASE WHEN m.deleted_at IS NOT NULL THEN 'deleted' END AS state,
            substr(parent.body,1,240) AS quote FROM messages m
            LEFT JOIN messages parent ON parent.scope=m.scope AND parent.mid=m.reply AND parent.topic IS m.topic
            WHERE m.body IS NOT NULL`,
        verification: `SELECT bot_id||':'||chat_id AS scope,chat_id AS title,user_id AS sender,status AS state,
            updated_at AS sent, message_id AS mid, status='pending' AND updated_at<=unixepoch()-300 AS overdue FROM verifications`,
    };
    if (!Object.hasOwn(queries, kind)) return c.notFound();
    if (kind === "reviews") await ensureActorColumn(c.env.DB);
    const term = (c.req.query("q") || "").slice(0, 100);
    const offset = Math.max(0, Number.parseInt(c.req.query("offset") || "0") || 0);
    await ensureMembers(c.env.DB);
    let sql = `SELECT *, ${nicknameSql} AS nickname,
        CASE WHEN r.sender='Bot' THEN (SELECT json_object('id',id,'name',json_extract(profile,'$.name'),
            'username',json_extract(profile,'$.username')) FROM bot_profiles WHERE id=substr(r.scope,1,instr(r.scope,':')-1))
        ELSE (SELECT identity FROM member_profiles p WHERE p.scope=r.scope AND p.id=cast(r.sender AS TEXT)) END AS identity
        FROM (${queries[kind]}) r WHERE 1`;
    const args: string[] = [];
    const bot = c.req.query("bot");
    if (bot && kind === "messages" && isDiscordBot(bot)) {
        sql += " AND scope LIKE ?";
        args.push(bot + ":%");
    } else if (bot) {
        if (!/^\d+$/.test(bot)) return c.text("Invalid bot", 400);
        sql += " AND substr(scope,1,instr(scope,':')-1)=?";
        args.push(bot);
    }
    const group = c.req.query("group");
    if (group) {
        sql += ` AND ${groupKeySql}=?`;
        args.push(group);
    }
    const author = c.req.query("author");
    if (kind === "messages" && author === "bot") sql += " AND sender='Bot'";
    if (kind === "messages" && author === "human") sql += " AND sender!='Bot'";
    const urgent = "(confidence>=0.9 OR repeats>1)";
    if (priority && state === "priority") sql += " AND " + urgent;
    else if (kind === "verification" && state === "overdue") sql += " AND overdue=1";
    else if (state && kind !== "messages") {
        sql += " AND state=?";
        args.push(state);
    }
    if (term) {
        sql +=
            " AND instr(lower(coalesce(nickname,'')||' '||title||' '||sender||' '||coalesce(identity,'')||' @'||coalesce(json_extract(identity,'$.username'),'')" +
            (kind === "verification" ? "" : "||' '||coalesce(body,'')") +
            (kind === "reviews"
                ? "||' '||CASE WHEN state='pending' THEN coalesce(actor,user_id,'') ELSE '' END"
                : "") +
            "),lower(?))";
        args.push(term);
    }
    const order = priority ? `coalesce(${urgent},0) DESC,repeats DESC,` : "";
    const rows = await c.env.DB.prepare(
        sql + " ORDER BY " + order + "sent DESC,mid DESC,scope,sender LIMIT 51 OFFSET ?",
    )
        .bind(...args, offset)
        .all<Omit<Item, "actor"> & StoredActor & { id: string; state: string }>();
    if (kind === "reviews") return c.json(await reviewActors(c.env, rows.results));
    return c.json(
        rows.results.map(({ identity, ...row }) => ({
            ...row,
            actor: identity ? JSON.parse(identity) : undefined,
        })),
    );
});

records.get("/audit", async (c) => {
    const filters: string[] = [];
    const values: (string | number)[] = [];
    const discord = (c.req.query("scope") || c.req.query("group"))?.startsWith("discord:");
    for (const key of ["scope", "sender", "event", "mid", "before", "group", "since", "until"]) {
        const value = c.req.query(key);
        if (value === undefined) continue;
        if (key === "event" && value === "rate_limited") {
            filters.push("event='ai' AND json_extract(detail,'$.rateLimitCount')>0");
        } else if (key === "event" && value === "compaction_failed") {
            filters.push("event='ai' AND json_extract(detail,'$.compactionFailure') IS NOT NULL");
        } else if (key === "group") {
            filters.push(groupKeySql + "=?");
            values.push(value);
        } else if (key === "mid" && (discord || value.startsWith("d") || discordId.test(value))) {
            const id = value.replace(/^d0*/, "");
            if (!discordId.test(id)) return c.text("Invalid filter", 400);
            filters.push("mid=?");
            values.push(discordMessageKey(id));
        } else if (key === "mid" || key === "before" || key === "since" || key === "until") {
            if (!Number.isSafeInteger(+value) || +value < 1) return c.text("Invalid filter", 400);
            filters.push({ mid: "mid=?", before: "id<?", since: "occurred>=?", until: "occurred<?" }[key]);
            values.push(+value);
        } else {
            filters.push(key + "=?");
            values.push(value);
        }
    }
    await ensureMembers(c.env.DB);
    const member = c.req.query("member")?.trim();
    if (member) {
        filters.push(`EXISTS (SELECT 1 FROM member_profiles p WHERE p.scope=a.scope AND p.id=a.sender AND
            (p.id=? OR instr(lower(coalesce(json_extract(p.identity,'$.name'),'')||' @'||
                coalesce(json_extract(p.identity,'$.username'),'')),lower(?))>0))`);
        values.push(member, member);
    }
    const where = filters.length ? " WHERE " + filters.join(" AND ") : "";
    const query = c.env.DB.prepare(`SELECT a.*,
        (SELECT identity FROM member_profiles p WHERE p.scope=a.scope AND p.id=a.sender) AS member,
        (SELECT identity FROM member_profiles p WHERE p.scope=a.scope AND p.id=json_extract(a.detail,'$.operatorId')) AS operator
        FROM audit_events a${where} ORDER BY id DESC LIMIT 100`);
    const rows = await (values.length ? query.bind(...values) : query).all<{
        detail: string;
        member: string;
        operator: string;
    }>();
    return c.json(
        rows.results.map(({ detail, member, operator, ...row }) => {
            const { actorAlias, ...info } = JSON.parse(detail);
            return {
                ...row,
                detail: info,
                member: member && JSON.parse(member),
                operator: operator && JSON.parse(operator),
            };
        }),
    );
});
