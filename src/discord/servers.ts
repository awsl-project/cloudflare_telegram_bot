import {
    ChannelType,
    OverwriteType,
    PermissionFlagsBits as P,
    Routes,
    type APIOverwrite,
    type APIGuildMember,
    type RESTGetAPICurrentUserGuildsResult,
    type RESTGetAPIGuildChannelsResult,
} from "discord-api-types/v10";
import { belongsToDiscord, discordId } from "../../shared/groups";
import type { Configuration, DiscordApp } from "../type";
import { discord } from "./rest";

export async function servers(app: DiscordApp) {
    const rest = discord(app.token);
    const guilds: RESTGetAPICurrentUserGuildsResult = [];
    const query = new URLSearchParams({ limit: "200" });
    for (;;) {
        const page = (await rest.get(Routes.userGuilds(), { query })) as RESTGetAPICurrentUserGuildsResult;
        guilds.push(...page);
        if (page.length < 200) return guilds;
        query.set("after", page[page.length - 1].id);
    }
}

function permissions(base: bigint, guild: string, member: APIGuildMember, rules: APIOverwrite[]) {
    if (base & P.Administrator) return P.ViewChannel | P.SendMessages | P.ReadMessageHistory;
    const apply = (items: APIOverwrite[]) => {
        let allow = 0n,
            deny = 0n;
        for (const item of items) {
            allow |= BigInt(item.allow);
            deny |= BigInt(item.deny);
        }
        base = (base & ~deny) | allow;
    };
    apply(rules.filter((r) => r.id === guild));
    apply(rules.filter((r) => r.type === OverwriteType.Role && member.roles.includes(r.id)));
    apply(rules.filter((r) => r.type === OverwriteType.Member && r.id === member.user.id));
    return base;
}

export async function enableServer(config: Configuration, app: DiscordApp, id: string, report?: { locked: number; enabled: number; missingView: number; missingSend: number }) {
    const server = (await servers(app)).find((g) => g.id === id);
    if (!server) return;
    const rest = discord(app.token);
    const [member, channels] = await Promise.all([
        rest.get(Routes.guildMember(id, app.id)) as Promise<APIGuildMember>,
        rest.get(Routes.guildChannels(id)) as Promise<RESTGetAPIGuildChannelsResult>,
    ]);
    if (member.user.id !== app.id) throw new Error("Unexpected bot");
    const required = P.ViewChannel | P.SendMessages;
    const groups = new Map(config.groups.filter((g) => belongsToDiscord(g, app.key)).map((g) => [g.id, g]));
    let count = 0,
        history = 0;
    for (const channel of channels) {
        if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) continue;
        if ((channel.guild_id && channel.guild_id !== id) || !discordId.test(channel.id))
            throw new Error("Unexpected Discord channel");
        const allowed = permissions(BigInt(server.permissions), id, member, channel.permission_overwrites ?? []);
        if (report) {
            const locked = channel.permission_overwrites?.some((r) => r.id === id && (BigInt(r.deny) & P.ViewChannel));
            if (locked) report.locked++;
            if (!(allowed & P.ViewChannel)) report.missingView++;
            else if (!(allowed & P.SendMessages)) report.missingSend++;
            else if (locked) report.enabled++;
        }
        if ((allowed & required) !== required) continue;
        const key = id + ":" + channel.id;
        const group = groups.get(key);
        const keep = !!(allowed & P.ReadMessageHistory);
        const flags = [true, keep, true, group?.flags[3] ?? false];
        const fields = { flags, serverName: server.name, title: channel.name };
        if (group) Object.assign(group, fields);
        else config.groups.push({ platform: "discord", discordBot: app.key, id: key, ...fields });
        count++;
        if (keep) history++;
    }
    return { count, history };
}
