export const groupFeatures = {
  telegram: {
    GREET_CHAT_IDS: "双语欢迎",
    VERIFY_CHAT_IDS: "入群验证",
    CONTEXT_CHAT_IDS: "聊天记录",
    AI_CHAT_IDS: "@ 答疑",
    AUTO_REPLY_CHAT_IDS: "自动答疑",
    MODERATION_CHAT_IDS: "广告审核",
  },
  discord: {
    DISCORD_CHANNELS: "斜杠命令",
    DISCORD_CONTEXT_CHANNELS: "聊天记录",
    DISCORD_ASK_CHANNELS: "AI 问答 /ask",
    DISCORD_MANAGEMENT_CHANNELS: "手动管理",
  },
} as const;

export type Group = {
  platform: keyof typeof groupFeatures;
  id: string;
  nickname?: string;
  title?: string;
  flags: boolean[];
  bots?: string[];
  discordBot?: string;
  discordName?: string;
  serverName?: string;
};

export const isDiscordBot = (key: string) => /^discord:[0-9]{16,20}$/.test(key);
export const groupKey = ({ platform, id, discordBot }: Group) => (discordBot ?? platform) + ":" + id;
export const belongsToDiscord = (g: Group, key: string) =>
  g.platform === "discord" && g.discordBot === key;
export const discordServerKey = (scope: string) => scope.slice(0, scope.lastIndexOf(":"));
export const libraryKey = (g: Group) =>
  g.platform === "discord" ? discordServerKey(groupKey(g)) : groupKey(g);

export function libraryTargets(groups: Group[], translate: (s: string) => string) {
  const result = new Map<string, { key: string; name: string; group: Group; count: number }>();
  for (const group of groups) {
    const key = libraryKey(group);
    const target = result.get(key);
    if (target) {
      target.count++;
      continue;
    }
    const name = group.platform === "telegram"
      ? groupName(group, translate)
      : group.serverName || translate("服务器") + " " + group.id.split(":")[0];
    result.set(key, { key, name, group, count: 1 });
  }
  return Array.from(result.values());
}

export function groupName(g: Group, translate: (s: string) => string) {
  const name = g.nickname || g.title || translate(g.platform === "discord" ? "频道 " : "群聊 ") + g.id.slice(-6);
  return g.discordName ? g.discordName + " · " + name : name;
}

export function scopeBot(scope: string) {
  const parts = scope.split(":");
  return parts[0] === "discord" ? parts[0] + ":" + parts[1] : parts[0];
}

export function discordCommandsEnabled(g: Group) {
  return (
    g.platform === "discord" && g.flags[Object.keys(groupFeatures.discord).indexOf("DISCORD_CHANNELS")]
  );
}

export const discordId = /^\d{16,20}$/;
export const discordMessageKey = (id: string) => "d" + id.padStart(20, "0");

export function messageSource({ scope, mid }: { scope: string; mid: number | string }) {
  const [owner, chat] = scope.split(":");
  if (owner === "discord") {
    const [guild, channel] = scope.split(":").slice(-2);
    const id = String(mid).replace(/^d0*/, "");
    const link =
      discordId.test(guild) && discordId.test(channel) && discordId.test(id)
        ? `https://discord.com/channels/${guild}/${channel}/${id}`
        : null;
    return { discord: true, group: channel, id, link };
  }
  const link = /^-100\d+$/.test(chat) && mid ? "https://t.me/c/" + chat.slice(4) + "/" + mid : null;
  return { discord: false, group: chat, id: mid, link };
}
