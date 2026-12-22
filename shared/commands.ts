export type Command = {
  command: string;
  description: string;
  enabled: boolean;
  url: string;
  method: "GET" | "POST";
  passArgs: boolean;
  path: string;
  reply: "text" | "photo";
};

export type Catalog = { version: string; commands: Command[] };

export const reserved = ["start", "ping"];
export const maxCommands = 99;
export const commandName = /^[a-z0-9_]{1,32}$/;
