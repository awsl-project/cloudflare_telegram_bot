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
export type Library = Record<keyof typeof libraryLimits, string> & { groups: "all" | string[] };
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

export type Summary = {
  ready: boolean;
  groups: Group[];
  model: string;
  defaultModel: boolean;
  pushKey?: string;
  bot: string;
  accessEmail?: string;
  stats: { pending: number; removed: number; total: number; verifying: number };
  activity: { hour: number; total: number }[];
  devices: { id: string; device: string; created: number }[];
  settings: Settings;
};
export type Actor = { id: string; name?: string };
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
