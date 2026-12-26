export const protocols = {
  responses: { label: "OpenAI Responses", path: "/v1/responses" },
  chat: { label: "OpenAI Chat Completions", path: "/v1/chat/completions" },
  messages: { label: "Anthropic Messages", path: "/v1/messages" },
};

export type Protocol = keyof typeof protocols;
export type AIOptions = {
  protocol?: Protocol;
  temperature?: number;
  effort?: string;
  classificationFormat?: "json" | "json_schema";
};

export const gpt6Models: readonly string[] = ["gpt-6-luna", "gpt-6.1-terra"];

export function efforts(protocol: Protocol, model: string) {
  if (protocol === "chat" && model === "gpt-6-luna") return ["none"];
  const levels = ["low", "medium", "high", "xhigh", "max"];
  if (protocol === "messages") return levels;
  if (!gpt6Models.includes(model)) levels.unshift("minimal");
  return ["none", ...levels];
}

export function supportsTemperature(protocol: Protocol, model: string, effort: string) {
  if (protocol === "messages") return false;
  if (effort) return effort === "none";
  return !gpt6Models.includes(model);
}
