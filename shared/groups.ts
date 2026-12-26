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
};

export const groupKey = ({ platform, id }: Group) => platform + ":" + id;
export const groupName = (g: Group, translate: (s:string)=>string) =>
  g.nickname || g.title || translate(g.platform === "discord" ? "频道 " : "群聊 ") + g.id.slice(-6);

export function discordCommandsEnabled(g: Group) {
  return (
    g.platform === "discord" && g.flags[Object.keys(groupFeatures.discord).indexOf("DISCORD_CHANNELS")]
  );
}

export const discordId = /^\d{16,20}$/;
export const discordMessageKey = (id: string) => "d" + id.padStart(20, "0");

export function messageSource({ scope, mid }: { scope: string; mid: number | string }) {
  const [owner, chat, channel] = scope.split(":");
  if (owner === "discord") {
    const id = String(mid).replace(/^d0*/, "");
    const link =
      discordId.test(chat) && discordId.test(channel) && discordId.test(id)
        ? `https://discord.com/channels/${chat}/${channel}/${id}`
        : null;
    return { discord: true, group: channel, id, link };
  }
  const link = /^-100\d+$/.test(chat) && mid ? "https://t.me/c/" + chat.slice(4) + "/" + mid : null;
  return { discord: false, group: chat, id: mid, link };
}
