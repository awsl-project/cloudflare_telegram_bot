export type Command = {
  command: string;
  description: string;
  enabled: boolean;
  url: string;
  method: "GET" | "POST";
  headers?: Record<string, string>;
  body?: Record<string, unknown>;
  passArgs: boolean;
  path: string;
  reply: "text" | "photo";
};

export type Catalog = { version: string; commands: Command[] };

export const reserved = ["start", "ping"];
export const maxCommands = 99;
export const commandName = /^[a-z0-9_]{1,32}$/;

export function validateRequest({ headers, body, method }: Pick<Command, "headers" | "body" | "method">) {
  if (headers !== undefined) {
    if (
      !headers ||
      typeof headers !== "object" ||
      Array.isArray(headers) ||
      JSON.stringify(headers).length > 4096
    )
      throw new Error("请求头需要是 4096 字符以内的 JSON 对象");
    for (const [key, value] of Object.entries(headers)) {
      if (
        !/^[a-z][a-z0-9-]{0,62}$/i.test(key) ||
        /^(?:host|connection|content-length|content-type|transfer-encoding|upgrade|origin|referer|forwarded|proxy-.*|sec-.*|cf-.*|x-forwarded-.*)$|authorization|cookie|token|api-key|secret/i.test(
          key,
        ) ||
        typeof value !== "string" ||
        !/^[ -~]*$/.test(value)
      )
        throw new Error("仅允许非敏感请求头，值须为单行 ASCII 文本");
    }
  }
  if (
    body !== undefined &&
    (method !== "POST" ||
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      JSON.stringify(body).length > 8192)
  )
    throw new Error("POST 请求体需要是 8192 字符以内的 JSON 对象");
}
