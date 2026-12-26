import type { Group } from "./groups";
export type { Group } from "./groups";

export const refreshDays = 3;
export const settingLimits = {
  days: 3650,
  count: 1000000,
  cooldown: 86400,
  adThreshold: 100,
  replyThreshold: 100,
};
export const libraryLimits = {
  name: 64,
  repo: 160,
  branch: 128,
  docs: 256,
  wiki: 1024,
};
export type Library = Record<keyof typeof libraryLimits, string> & { id?: string; groups: "all" | string[] };
export const textLimits = {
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
export type Settings = Record<keyof typeof settingLimits, number> &
  Record<keyof typeof textLimits, string> & { libraries: Library[] };

export type DiscordPrompt = { instructions: string; version: string };

export type Summary = {
  ready: boolean;
  database: "empty" | "migration" | "ready";
  groups: Group[];
  model: string;
  services: import("./ai").AIOptions & {
    revision: string;
    url: string;
    ai: boolean;
    github: boolean;
    subject: string;
    discordBots: { key: string; id: string; name: string }[];
  };
  pushKey?: string;
  bots: BotProfile[];
  discordPrompts: Record<string, DiscordPrompt>;
  accessEmail?: string;
  stats: { pending: number; removed: number; total: number; verifying: number };
  activity: { hour: number; total: number }[];
  devices: { id: string; device: string; created: number; muted: Record<string, boolean> }[];
  settings: Settings;
};
export type Actor = { id: string; name?: string; username?: string };
export type Item = {
  actor?: Actor;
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
  rev?: number;
  repeats?: number;
  overdue?: number;
  confidence?: number | null;
  rescored_kind?: "ad" | "scam" | "question" | "other" | null;
  context?: Item[];
  removal?: { count: number; version: string; canBan: boolean };
  reply?: number;
  quote?: string;
};
export type BotStatus = {
  info: {
    configured: boolean;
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

export const features = {
  greet: "双语欢迎",
  verify: "入群验证",
  keep: "聊天记录",
  ai: "@ 答疑",
  auto: "自动答疑",
  moderate: "广告审核",
} as const;
export const ruleKeys = [
  "cooldown",
  "replyThreshold",
  "adThreshold",
  "instructions",
  "classification",
  "welcome",
  "verify",
  "button",
  "verified",
  "onlyMember",
  "unavailable",
  "success",
] as const;
export type Rules = Pick<Settings, (typeof ruleKeys)[number]> & {
  switches: Record<keyof typeof features, boolean>;
};
export type Overrides = Partial<Omit<Rules, "switches">> & { switches?: Partial<Rules["switches"]> };
export type BotProfile = {
  id: string;
  name: string;
  username?: string;
  version: string;
  rules: Rules;
  groups: Record<string, Overrides>;
  libraries: string[];
};
export function effectiveRules(bot: BotProfile, group?: string): Rules {
  const changes = (group && bot.groups[group]) || {};
  return { ...bot.rules, ...changes, switches: { ...bot.rules.switches, ...changes.switches } };
}

export function enabledFeatures(bot: BotProfile, group: Group) {
  if (!group.bots?.includes(bot.id)) return [];
  const switches = effectiveRules(bot, group.id).switches;
  return (Object.keys(features) as (keyof typeof features)[])
    .filter((key) => switches[key])
    .map((key) => features[key]);
}
