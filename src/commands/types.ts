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
