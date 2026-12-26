import { libraryLimits, settingLimits, textLimits, type Settings, type Library } from "../shared/admin";
import { endpoint } from "./commands/webhook";

export const defaults: Settings = {
    days: 30,
    count: 100000,
    cooldown: 60,
    adThreshold: 80,
    replyThreshold: 90,
    libraries: [],
    instructions:
        "Help group members understand the project, deploy it and troubleshoot problems. Give concise answers in the speaker's language.",
    classification:
        "Requests for a project introduction, setup help, feature explanations or troubleshooting are questions. Chatter, resolved problems and unrelated questions are other.",
    welcome: "👋 Welcome, {user}!\n\n欢迎加入本群！",
    verify: "👋 Welcome, {user}! Tap Verify to start chatting.\n\n欢迎加入本群！请点击下方按钮验证后发言。",
    button: "✅ Verify / 点击验证",
    verified: "✅ Welcome, {user}! Verification successful.\n\n验证成功，欢迎加入本群！",
    onlyMember: "Only the new member can verify.\n仅限该新成员本人验证。",
    unavailable: "Verification unavailable. Contact an admin.\n验证不可用，请联系管理员。",
    success: "Verified! / 验证成功！",
    pushTitle: "有一条消息待审核",
    pushBody: "打开管理后台查看详情。",
};

export async function settings(db: D1Database): Promise<Settings> {
    const saved = await db.prepare("SELECT value FROM settings WHERE id=1").first<string>("value");
    if (!saved) return defaults;
    return { ...defaults, ...JSON.parse(saved) };
}

export async function importSettings(db: D1Database): Promise<Settings> {
    const saved = await db.prepare("SELECT value FROM settings WHERE id=1").first<string>("value");
    const { repo, branch, docs, wiki, ...values } = JSON.parse(saved ?? "{}");
    if (repo && !values.libraries)
        values.libraries = [
            {
                name: repo.slice(0, libraryLimits.name),
                repo,
                branch: branch || "main",
                docs: docs || "",
                wiki: wiki || "",
                groups: "all",
            },
        ];
    return { ...defaults, ...values };
}

export function updateSettings(current: Settings, patch: unknown, groups: string[] = []) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch) || !Object.keys(patch).length)
        throw new Error("Invalid settings");
    const next = { ...current };
    for (const [key, value] of Object.entries(patch)) {
        if (key === "libraries") {
            if (!Array.isArray(value)) throw new Error(key);
            next.libraries = value.map((item) => {
                const previous = item.id && current.libraries.find((lib) => lib.id === item.id);
                if (item.id !== undefined && !previous) throw new Error("Unknown library");
                const existing = previous && Array.isArray(previous.groups) ? previous.groups : [];
                const lib = validateLibrary(item, [...groups, ...existing]);
                return { ...lib, id: item.id ?? crypto.randomUUID() };
            });
            if (new Set(next.libraries.map(lib => lib.id)).size !== value.length) throw new Error("id");
            if (new Set(next.libraries.map((lib) => lib.name)).size !== value.length) throw new Error("name");
            const docs = next.libraries.filter((lib) => lib.wiki);
            for (const [i, lib] of docs.entries()) {
                const overlaps = docs
                    .slice(i + 1)
                    .some(
                        (other) =>
                            lib.repo.toLowerCase() === other.repo.toLowerCase() &&
                            lib.branch === other.branch &&
                            (!lib.docs ||
                                !other.docs ||
                                (lib.docs + "/").startsWith(other.docs + "/") ||
                                (other.docs + "/").startsWith(lib.docs + "/")),
                    );
                if (overlaps) throw new Error("Overlapping document directories");
            }
            continue;
        }
        if (Object.hasOwn(settingLimits, key)) {
            const k = key as keyof typeof settingLimits;
            if (!Number.isSafeInteger(value) || value < 0 || value > settingLimits[k]) throw new Error(key);
            next[k] = value;
            continue;
        }
        const k = key as keyof typeof textLimits;
        if (!Object.hasOwn(textLimits, k) || typeof value !== "string" || value.length > textLimits[k])
            throw new Error(key);
        const text = value.trim();
        if (!text) throw new Error(key);
        if (["welcome", "verify", "verified"].includes(k) && text.split("{user}").length !== 2)
            throw new Error(key);
        next[k] = text;
    }
    return next;
}

function validateLibrary(input: Library, groups: string[]): Library {
    const { name, repo, branch, docs, wiki, groups: scope } = input;
    const next = { name, repo, branch, docs, wiki, groups: scope };
    for (const key of Object.keys(libraryLimits) as (keyof typeof libraryLimits)[]) {
        if (typeof next[key] !== "string" || next[key].length > libraryLimits[key]) throw new Error(key);
        next[key] = next[key].trim();
    }
    if (!next.name || !next.branch) throw new Error("library");
    if (next.groups !== "all") {
        if (!Array.isArray(next.groups) || next.groups.some((key) => !groups.includes(key)))
            throw new Error("groups");
        next.groups = [...new Set(next.groups)];
    }
    if (!/^[\w-]+\/[\w.-]+$/.test(next.repo)) throw new Error("repo");
    if (next.repo.endsWith("/.") || next.repo.endsWith("/..")) throw new Error("repo");
    next.docs = next.docs.replace(/^\/+|\/+$/g, "");
    for (const path of [next.branch, next.docs]) {
        if (path && path.split("/").some((part) => !/^[\p{L}\p{N}_.-]+$/u.test(part) || /^\.{1,2}$/.test(part)))
            throw new Error("path");
    }
    if (next.wiki) {
        const url = endpoint(next.wiki);
        if (!next.repo || url.search) throw new Error("wiki");
        next.wiki = url.href.replace(/\/*$/, "/");
    }
    return next;
}
