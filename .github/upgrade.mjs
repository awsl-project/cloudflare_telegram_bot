import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const slug = "cloudflare-bot-console",
  previous = "cloudflare_telegram_bot";
const base =
  "https://api.cloudflare.com/client/v4/accounts/" + process.env.CLOUDFLARE_ACCOUNT_ID + "/workers/";
async function api(path, method = "GET", body) {
  const r = await fetch(base + path, {
    method,
    headers: {
      Authorization: "Bearer " + process.env.CLOUDFLARE_API_TOKEN,
      "Content-Type": "application/json",
    },
    body: body && JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  const data = await r.json();
  if (!r.ok || !data.success) {
    console.log(
      method,
      r.status,
      data.errors?.map((e) => [e.code, e.message?.replace(/[a-z0-9]{24,}/gi, "…").slice(0, 170)]),
    );
    throw new Error("Cloudflare operation failed");
  }
  return data.result;
}
const run = (args, input) =>
  execFileSync("node_modules/.bin/wrangler", args, {
    encoding: "utf8",
    input,
    stdio: ["pipe", "pipe", "ignore"],
  });
const [state] = JSON.parse(
  run([
    "d1",
    "execute",
    "cloudflare-telegram-bot-db",
    "--remote",
    "--json",
    "--command",
    "SELECT verified,checks FROM console_config WHERE id=1",
  ]),
);
const row = state.results[0];
const checks = JSON.parse(row.checks);
assert(
  row.verified &&
    checks.bots &&
    checks.connected === checks.bots &&
    checks.host &&
    checks.ai &&
    checks.groups &&
    checks.push,
);
const services = (await api("workers?per_page=100")).filter((v) => [previous, slug].includes(v.name));
assert.equal(services.length, 1);
const current = services[0];
const expected = "bot-console.awsl.uk";
const old = "telegrambot.awsl.uk";
async function bindings(name) {
  const { bindings } = await api("scripts/" + name + "/settings");
  const names = bindings.map((b) => b.name);
  for (const key of [
    "DB",
    "AGENT",
    "ADMIN_SECRET",
    "ENCRYPTION_KEY",
    "CF_ACCESS_TEAM_DOMAIN",
    "CF_ACCESS_AUD",
  ])
    assert(names.includes(key), key);
  return bindings;
}
const before = await bindings(current.name);
const signature = (bindings) => bindings.map((b) => [b.name, b.type, b.namespace_id, b.id]).sort();
const domains = () => api("domains");
const hasDomain = (list, name) => list.some((v) => v.service === name && v.hostname === expected);
assert(hasDomain(await domains(), current.name));
console.log("Verified current Worker bindings and D1 migration");
if (current.name !== slug) {
  const renamed = await api("workers/" + current.id, "PATCH", { name: slug });
  assert(renamed.name === slug && renamed.id === current.id);
  console.log("Renamed original Worker in place");
  await new Promise((r) => setTimeout(r, 5000));
}
assert.deepEqual(signature(await bindings(slug)), signature(before));
const list = await domains();
assert(hasDomain(list, slug));
console.log("Confirmed Worker bindings and custom domain");
if (process.argv[2] === "cleanup") {
  const deprecated = list.find((v) => v.hostname === old && v.service === slug);
  if (deprecated) await api("domains/" + deprecated.id, "DELETE");
  assert(!(await domains()).some((v) => v.hostname === old && v.service === slug));
  console.log("Retired obsolete Worker domain");
  const business = [
    "TELEGRAM_BOT_TOKENS",
    "VAPID_KEYS",
    "VAPID_SUBJECT",
    "GITHUB_TOKEN",
    "OPENAI_API_KEY",
    "OPENAI_MODEL",
    "OPENAI_API_URL",
    "MODERATION_CHAT_IDS",
    "AI_CHAT_IDS",
    "AUTO_REPLY_CHAT_IDS",
    "CONTEXT_CHAT_IDS",
    "GREET_CHAT_IDS",
    "VERIFY_CHAT_IDS",
    "BOT_NAME",
    "TELEGRAM_WEBHOOK_HOST",
  ];
  const names = before
    .filter((b) => b.type === "secret_text" && business.includes(b.name))
    .map((b) => b.name);
  if (names.length) run(["secret", "bulk"], JSON.stringify(Object.fromEntries(names.map((n) => [n, null]))));
  const final = await bindings(slug);
  assert(!final.some((b) => business.includes(b.name)));
  console.log("Verified legacy variables retired and infrastructure bindings preserved");
}
