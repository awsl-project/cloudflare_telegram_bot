export const groupFeatures = {
  GREET_CHAT_IDS: "双语欢迎",
  VERIFY_CHAT_IDS: "入群验证",
  CONTEXT_CHAT_IDS: "聊天记录",
  AI_CHAT_IDS: "@ 答疑",
  AUTO_REPLY_CHAT_IDS: "自动答疑",
  MODERATION_CHAT_IDS: "广告审核",
} as const;
export const settingLimits = {
  days: 3650,
  count: 1000000,
  cooldown: 86400,
  adThreshold: 100,
  replyThreshold: 100,
};
export const textLimits = {
  repo: 160,
  branch: 128,
  docs: 256,
  wiki: 1024,
  instructions: 4000,
  classification: 2000,
  welcome: 1800,
  verify: 1800,
  verified: 1800,
  button: 64,
  onlyMember: 200,
  unavailable: 200,
  success: 200,
  pushTitle: 60,
  pushBody: 180,
};
export type Settings = Record<keyof typeof settingLimits, number> & Record<keyof typeof textLimits, string>;

export type Group = {
  platform: "telegram" | "discord";
  id: string;
  nickname?: string;
  flags: boolean[];
};

export type Summary = {
  ready: boolean;
  groups: Group[];
  model: string;
  pushKey?: string;
  bot: string;
  accessEmail?: string;
  stats: { pending: number; removed: number; total: number; verifying: number };
  activity: { hour: number; total: number }[];
  devices: { id: string; device: string; created: number }[];
  settings: Settings;
};
export type Item = {
  id?: string;
  scope: string;
  mid: number | string;
  nickname?: string;
  topic?: number | null;
  title: string;
  body: string | null;
  sender: string;
  state?: string;
  sent: number;
  reason?: string;
  risk?: string;
  confidence?: number | null;
  rescored_kind?: "ad" | "scam" | "question" | "other" | null;
  context?: Item[];
  removal?: { count: number; version: string; canBan: boolean };
  reply?: number;
  quote?: string;
};
export type BotStatus = {
  info: {
    url?: string;
    pending_update_count: number;
    last_error_date?: number;
    last_error_message?: string;
    allowed_updates?: string[];
  };
  commands: { command: string }[];
  verification?: {
    configured: number;
    ready: number;
    publicGroups?: { username: string; canDeleteMessages: boolean }[];
  };
};
