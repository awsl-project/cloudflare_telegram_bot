import { $, api, date, empty, esc, icon, toast, confirmDialog } from "./ui.js";

export type Item = {
    id?: string;
    scope: string;
    mid: number;
    title: string;
    body: string;
    sender: string;
    state: string;
    sent: number;
    reason?: string;
    risk?: string;
    context?: Item[];
    reply?: number;
};
const states: Record<string, string> = {
    pending: "待处理",
    ignored: "已忽略",
    deleted: "已删除",
    mistake: "误报",
    expired: "已过期",
    edited: "已编辑",
    deleting: "删除中",
    verified: "已验证",
    cancelled: "已取消",
    joining: "入群中",
    left: "已退群",
    verifying: "验证中",
    retry: "待重试",
    retry_muted: "等待恢复",
};
export function badge(item: Item) {
    if (!item.state) return "";
    const color = item.state === "pending" ? "warn" : item.state === "verified" ? "good" : "";
    return `<span class="badge ${color}">${esc(states[item.state] || item.state)}</span>`;
}
const risk = (item: Item) => (item.risk === "scam" ? "疑似诈骗" : "疑似广告");
const itemTitle = (item: Item) => (item.risk ? risk(item) : String(item.sender));
const jump = (item: Item) => {
    const group = item.scope.split(":")[1];
    return /^-100\d+$/.test(group) && item.mid
        ? `<a class="more" target="_blank" rel="noopener noreferrer" href="https://t.me/c/${group.slice(4)}/${Number(item.mid)}">查看原消息 ↗</a>`
        : "";
};
let request = 0;
let searchTimer: number;
export async function inbox(kind: string, title: string, id = "") {
    const tabs =
        kind === "reviews"
            ? ["pending", "deleted", "ignored", "mistake", ""]
            : kind === "verification"
              ? ["", "pending", "verified", "cancelled"]
              : [""];
    let filter = id ? "" : tabs[0],
        query = "",
        items: Item[] = [];
    const section = document.createElement("section");
    section.className = "inbox";
    section.innerHTML = `<div class="head"><h1>${title}</h1><div class="search">${icon("search")}<input type="search" placeholder="搜索${title}" aria-label="搜索"></div></div>
    <div class="tabs"></div><div class="split"><div class="list"></div><div class="detail"></div></div>`;
    $("#page").replaceChildren(section);
    const list = $(".list"),
        detail = $(".detail"),
        tabBar = $(".tabs");
    function show(item: Item, open = false) {
        if (!section.isConnected) return;
        list.querySelectorAll(".item").forEach((el, i) =>
            el.classList.toggle("active", items[i] === item || (!!item.id && item.id === items[i].id)),
        );
        section.classList.toggle("viewing", open);
        detail.scrollTop = 0;
        detail.innerHTML = `<article><button class="mobile" data-action="back">${icon("back")}返回列表</button>
        <div class="row flow">${badge(item)}<time>${date(item.sent)}</time></div>
        <h2>${esc(item.title)}</h2><p>${esc(item.sender)} · 消息 #${item.mid || "—"}</p>
        <dl>${item.body ? `<dt>消息原文</dt><dd class="original">${esc(item.body)}</dd>` : ""}
        ${item.reason ? `<dt>判断依据 · ${risk(item)}</dt><dd>${esc(item.reason)}</dd>` : ""}
        ${item.reply ? `<dt>引用消息</dt><dd>#${Number(item.reply)}</dd>` : ""}
        ${item.context?.length ? `<dt>此前群聊</dt><dd>${item.context.map((m) => `<div class="preview"><small>${esc(m.sender)}</small>${esc(m.body)}</div>`).join("")}</dd>` : ""}</dl>
        <div class="block">${jump(item)}</div></article>
        ${
            kind === "reviews" && item.state === "pending"
                ? `<div class="actions row"><button class="outline" data-decision="mistake">误报</button>
        <button class="outline" data-decision="ignored">忽略</button><button class="danger" data-decision="deleted">${icon("trash")}删除消息</button></div>`
                : ""
        }`;
        detail.querySelectorAll<HTMLButtonElement>("[data-decision]").forEach(
            (btn) =>
                (btn.onclick = async () => {
                    const action = btn.dataset.decision;
                    if (
                        action === "deleted" &&
                        !(await confirmDialog(
                            "删除群内原消息？",
                            "此操作将由机器人在 Telegram 群中执行，无法撤销。",
                        ))
                    )
                        return;
                    detail.querySelectorAll("button").forEach((b) => (b.disabled = true));
                    try {
                        await api("reviews/" + item.id, "POST", { action });
                        toast(action === "deleted" ? "已删除原消息" : "审核已完成");
                        if (location.hash.includes("/")) location.hash = "reviews";
                        else await load();
                        window.dispatchEvent(new Event("stats"));
                    } catch (e) {
                        toast((e as Error).message);
                        detail.querySelectorAll("button").forEach((b) => (b.disabled = false));
                    }
                }),
        );
    }
    let selected = 0;
    async function select(item: Item, open: boolean) {
        const token = ++selected;
        if (!item.id || item.state !== "pending") return show(item, open);
        detail.innerHTML = empty("refresh", "正在读取详情");
        try {
            const full = await api<Item>("reviews/" + item.id);
            if (token === selected) show(full, open);
        } catch (e) {
            if (token === selected) {
                detail.innerHTML = empty("reviews", (e as Error).message);
                toast((e as Error).message);
            }
        }
    }
    async function load(append = false) {
        if (!section.isConnected) return;
        const token = ++request;
        if (!append) {
            items = [];
            selected++;
            list.innerHTML = "";
            detail.innerHTML = "";
            section.classList.remove("viewing");
        }
        tabBar.innerHTML = tabs
            .map(
                (t) =>
                    `<button class="${filter === t ? "active" : ""}" data-tab="${t}">${states[t] || "全部"}</button>`,
            )
            .join("");
        const params = new URLSearchParams({ state: filter, q: query, offset: String(items.length) });
        try {
            const rows = await api<Item[]>("list/" + kind + "?" + params);
            if (token !== request || !section.isConnected) return;
            items.push(...rows.slice(0, 50));
            list.innerHTML =
                items
                    .map(
                        (
                            m,
                            i,
                        ) => `<button class="item" data-index="${i}"><div class="row"><strong>${esc(itemTitle(m))}</strong>
                <time>${date(m.sent)}</time></div><p class="truncate">${esc(m.body || m.reason || m.title)}</p>
                <div class="meta"><span class="truncate">${esc(m.title)}</span>${badge(m)}</div></button>`,
                    )
                    .join("") +
                (rows.length > 50 ? '<button class="pager outline" data-more>加载更多</button>' : "");
            if (!items.length) {
                list.innerHTML = empty(kind, query ? "没有匹配结果" : "暂无记录");
                detail.innerHTML = empty("check", "列表已清空");
            }
            if (id) {
                const target = id;
                id = "";
                await select({ id: target, state: "pending" } as Item, true);
            } else if (!append && items.length) await select(items[0], false);
        } catch (e) {
            toast((e as Error).message);
        }
    }
    list.onclick = (e) => {
        const btn = (e.target as HTMLElement).closest("button");
        if (btn?.hasAttribute("data-more")) void load(true);
        if (btn?.dataset.index) void select(items[Number(btn.dataset.index)], true);
    };
    tabBar.onclick = (e) => {
        const btn = (e.target as HTMLElement).closest("button");
        if (btn) {
            filter = btn.dataset.tab || "";
            void load();
        }
    };
    $<HTMLInputElement>(".search input").oninput = (e) => {
        clearTimeout(searchTimer);
        query = (e.target as HTMLInputElement).value.trim();
        searchTimer = window.setTimeout(() => void load(), 250);
    };
    await load();
}
