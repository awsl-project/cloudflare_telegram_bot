import { settingLimits, textLimits, type Settings } from "../shared/admin";
import { endpoint } from "./commands/webhook";

export const defaults: Settings = {
    days: 30,
    count: 100000,
    cooldown: 60,
    adThreshold: 80,
    replyThreshold: 90,
    repo: "",
    branch: "main",
    docs: "",
    wiki: "",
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
    return saved ? { ...defaults, ...JSON.parse(saved) } : defaults;
}

export function updateSettings(current: Settings, patch: unknown) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch) || !Object.keys(patch).length)
        throw new Error("Invalid settings");
    const next = { ...current };
    for (const [key, value] of Object.entries(patch)) {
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
        if (!text && !["repo", "wiki", "docs"].includes(k)) throw new Error(key);
        if (["welcome", "verify", "verified"].includes(k) && text.split("{user}").length !== 2)
            throw new Error(key);
        next[k] = text;
    }
    if (next.repo && !/^[\w-]+\/[\w.-]+$/.test(next.repo)) throw new Error("repo");
    if (next.repo.endsWith("/.") || next.repo.endsWith("/..")) throw new Error("repo");
    next.docs = next.docs.replace(/^\/+|\/+$/g, "");
    for (const path of [next.branch, next.docs]) {
        if (
            path &&
            path.split("/").some((part) => !/^[\p{L}\p{N}_.-]+$/u.test(part) || /^\.{1,2}$/.test(part))
        )
            throw new Error("path");
    }
    if (next.wiki) {
        const url = endpoint(next.wiki);
        if (!next.repo || url.search) throw new Error("wiki");
        next.wiki = url.href.replace(/\/*$/, "/");
    }
    return next;
}
