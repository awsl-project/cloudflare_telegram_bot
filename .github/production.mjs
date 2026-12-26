import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import Cloudflare from "cloudflare";
import { experimental_readRawConfig } from "wrangler";

const worker = "cloudflare-bot-console";
const database = "cloudflare-bot-console-db";
const history = [
    { tag: "v1", new_sqlite_classes: ["GroupAgent"] },
    { tag: "v2", new_sqlite_classes: ["DiscordGateway"] },
    { tag: "v3", deleted_classes: ["DiscordGateway"] },
];

class CheckError extends Error {}

function check(ok, reason) {
    if (!ok) throw new CheckError(reason);
}

async function verify() {
    const after = process.argv[2] === "after";
    const { rawConfig: config } = experimental_readRawConfig({ config: after ? "wrangler.json" : "wrangler.toml" });
    const account = process.env.CLOUDFLARE_ACCOUNT_ID;
    check(account && (!config.account_id || config.account_id === account) && config.name === worker, "Unexpected target");
    const db = config.d1_databases?.find((b) => b.binding === "DB");
    check(db?.database_name === database, "Unexpected D1 configuration");
    check(isDeepStrictEqual(config.migrations, history.slice(0, 2), true) || isDeepStrictEqual(config.migrations, history, true),
        "Unknown migration history");
    const bindings = config.durable_objects.bindings;
    check(bindings.some((b) => b.name === "AGENT" && b.class_name === "GroupAgent" && !b.script_name),
        "Missing local GroupAgent");
    const client = new Cloudflare({ logLevel: "off" });
    const get = async (path) => (await client.get(`/accounts/${account}/${path}`)).result;
    const script = `workers/scripts/${worker}`;
    const { default_environment } = await get(`workers/services/${worker}`);
    const tag = default_environment.script.migration_tag;
    check(tag === "v3" || (!after && tag === "v2"), "Unexpected live migration tag");
    const { bindings: live } = await get(script + "/settings");
    const agent = live.find((b) => b.name === "AGENT" && b.type === "durable_object_namespace");
    check(agent?.class_name === "GroupAgent" && agent.namespace_id, "Cannot verify GroupAgent");
    const gateway = live.filter((b) => b.name === "DISCORD_GATEWAY" || b.class_name === "DiscordGateway");
    check(tag === "v3" ? !gateway.length : gateway.length === 1 && gateway[0].name === "DISCORD_GATEWAY" &&
        gateway[0].class_name === "DiscordGateway" && gateway[0].namespace_id && gateway[0].namespace_id !== agent.namespace_id,
        "Unexpected live Gateway binding");
    const id = live.find((b) => b.name === "DB" && b.type === "d1")?.id;
    check(id && (!db.database_id || db.database_id === id) && (await get("d1/database/" + id)).name === database,
        "D1 binding mismatch");
    const { deployments } = await get(script + "/deployments");
    const versions = deployments[0].versions;
    check(versions.length === 1 && versions[0].percentage === 100 && versions[0].version_id, "Unexpected traffic split");
    console.log(`${worker} version ${versions[0].version_id}, ${tag}, DB and GroupAgent verified`);
    const state = JSON.stringify([id, agent.namespace_id]);
    if (after) {
        check(state === readFileSync(".bindings-before", "utf8"), "Production bindings changed");
        return;
    }
    writeFileSync(".bindings-before", state, { flag: "wx", mode: 0o600 });
    db.database_id = id;
    config.durable_objects.bindings = bindings.filter((b) => b.name !== "DISCORD_GATEWAY");
    config.migrations = history;
    writeFileSync("wrangler.json", JSON.stringify(config), { mode: 0o600, flag: "wx" });
}

verify().catch((error) => {
    console.error("Production check failed:", error.status || (error instanceof CheckError ? error.message : error.name));
    process.exitCode = 1;
});
