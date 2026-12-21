import { $, api, confirmDialog, date, empty, esc, icon, toast, type Summary } from "./ui.js";
import { badge, inbox, type Item } from "./inbox.js";
import { devices, subscribe, unsubscribe } from "./devices.js";

const names: Record<string, string> = {
    overview: "工作概览",
    reviews: "消息审核",
    messages: "群聊记录",
    verification: "入群验证",
    groups: "群组管理",
    devices: "推送通知",
    settings: "系统设置",
};
const page = $("#page");
let summary: Summary;
let version = 0;
const theme = () =>
    localStorage.getItem("theme") || (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light");
function setTheme() {
    document.documentElement.dataset.theme = theme();
    $('[data-action="theme"]').innerHTML =
        theme() === "dark" ? icon("sun") + "浅色模式" : icon("moon") + "深色模式";
}
function navigation(tab: string) {
    $("#bot").textContent = summary.bot || "Telegram";
    $("nav").innerHTML = Object.entries(names)
        .map(
            ([key, label]) =>
                (key === "groups"
                    ? '<div class="label">管理</div>'
                    : key === "overview"
                      ? '<div class="label">工作空间</div>'
                      : "") +
                `<a class="${key === tab ? "active" : ""}" href="#${key}">${icon(key === "devices" ? "bell" : key)}${label}
        ${key === "reviews" && summary.stats?.pending ? `<b>${summary.stats.pending}</b>` : ""}</a>`,
        )
        .join("");
    $("#current").textContent = names[tab];
}
function overview(s: Summary) {
    const metrics: [string, string, number][] = [
        ["reviews", "待审核", s.stats.pending],
        ["messages", "24 小时消息", s.stats.total],
        ["verification", "待验证", s.stats.verifying],
        ["trash", "24 小时删除", s.stats.removed],
    ];
    const hour = Math.floor(Date.now() / 3600000);
    const points = Array.from(
        { length: 24 },
        (_, i) => s.activity.find((a) => a.hour === hour - 23 + i)?.total || 0,
    );
    const peak = Math.max(1, ...points);
    const path = points.map((v, i) => (i ? "L" : "M") + i * 40 + " " + (150 - (v * 135) / peak)).join(" ");
    const times = [0, 6, 12, 18, 23].map(
        (i) => new Date((hour - 23 + i) * 3600000).toTimeString().slice(0, 3) + "00",
    );
    return `<div class="metrics">${metrics.map(([ic, t, v]) => `<div class="metric"><div class="row">${icon(ic)}${t}</div><strong>${v.toLocaleString()}</strong></div>`).join("")}</div>
    <div class="head" style="margin:0"><h2>消息趋势</h2><small>每小时 · 近 24 小时</small></div>
    <div class="chart"><svg role="img" aria-label="最近 24 小时消息量，最高每小时 ${Math.max(...points)} 条" viewBox="0 0 920 150" preserveAspectRatio="none">
      <defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".2"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>
      <path d="M0 15H920 M0 60H920 M0 105H920 M0 150H920" fill="none" stroke="var(--line)" stroke-dasharray="4 4"/>
      <path d="${path} V150 H0Z" fill="url(#fill)"/><path d="${path}" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="2.5" stroke-linejoin="round" fill="none"/>
      ${points.map((v, i) => `<rect width="40" height="150" x="${i * 40 - 20}" fill="transparent"><title>${v} 条</title></rect>`).join("")}</svg>
      ${s.stats.total ? "" : '<div class="hint">尚无群聊记录</div>'}
      <div class="chart-labels">${times.map((t) => "<span>" + t + "</span>").join("")}</div></div>
      <div class="head"><h2>最近待审</h2><a class="more" href="#reviews">查看全部 ${icon("arrow")}</a></div><div id="latest"></div>`;
}
function settings(s: Summary) {
    return `<div class="block"><h2>机器人</h2><div class="line"><div><h3>Webhook 和命令</h3><p>手动初始化会更新 Telegram 订阅及命令菜单，并清理已关闭验证的群组。</p></div>
    <div class="row flow"><button class="outline" data-action="status">查询状态</button><button class="primary" data-action="init">初始化机器人</button></div></div>
    <pre id="result" hidden></pre></div>
    <div class="block"><h2>群聊与 AI</h2><div class="line"><div><h3>对话模型</h3><p>通过 Worker 环境变量管理</p></div><strong>${esc(s.model)}</strong></div>
    <form id="prefs">${(
        [
            ["days", "保留天数", "D1 聊天记录的保留时间，0 表示不限", 3650],
            ["count", "每群消息上限", "超过后优先清理最早的消息，0 表示不限", 1000000],
            ["cooldown", "自动答疑间隔（秒）", "仅影响未提及机器人的主动回复", 86400],
        ] as const
    )
        .map(
            ([k, t, h, max]) =>
                `<label class="line"><div><h3>${t}</h3><p>${h}</p></div><input name="${k}" type="number" min="0" max="${max}" required value="${s.settings[k]}"></label>`,
        )
        .join("")}
    <div class="line"><p>每 15 分钟清理一次。缩短保留期会清除历史记录。</p><button class="primary">保存设置</button></div></form></div>`;
}
function groups(s: Summary) {
    const labels = ["双语欢迎", "入群验证", "聊天记录", "@ 答疑", "自动答疑", "广告审核"];
    return `<div class="block"><h2>已配置群组 · ${s.groups.length}</h2>${s.groups.map((g) => `<div class="line"><h3>${esc(g.id)}</h3><div class="row flow">${labels.map((l, i) => `<span class="badge ${g.flags[i] ? "good" : ""}">${g.flags[i] ? "✓ " : ""}${l}</span>`).join("")}</div></div>`).join("") || empty("groups", "还没有配置群组")}</div>
    <p>绿色表示已启用。请在 Cloudflare Worker 的独立 Secret 中修改各功能白名单。</p>`;
}
async function render() {
    const generation = ++version;
    const [key, id] = location.hash.slice(1).split("/");
    const tab = Object.hasOwn(names, key) ? key : "overview";
    $("#app").classList.remove("open");
    try {
        const s = await api<Summary>("summary");
        if (generation !== version) return;
        summary = s;
        $("#login").hidden = true;
        $("#app").hidden = false;
        navigation(tab);
        page.scrollTop = 0;
        if (!s.ready) {
            page.innerHTML =
                '<div class="wrap"><h1>准备工作区</h1><div class="line"><div><h3>创建 D1 数据表</h3><p>保留已有记录。此操作不会修改 Telegram Webhook。</p></div><button class="primary" data-action="setup">准备数据库</button></div></div>';
            return;
        }
        if (["reviews", "messages", "verification"].includes(tab))
            return await inbox(tab, names[tab], id?.match(/^[a-f0-9-]{36}$/)?.[0]);
        const content =
            tab === "devices"
                ? devices(s)
                : tab === "settings"
                  ? settings(s)
                  : tab === "groups"
                    ? groups(s)
                    : overview(s);
        page.innerHTML = `<div class="wrap"><div class="head"><h1>${names[tab]}</h1>${tab === "overview" ? '<a href="#reviews" class="primary">进入审核 ' + icon("arrow") + "</a>" : ""}</div>${content}</div>`;
        if (tab === "overview") {
            const rows = await api<Item[]>("list/reviews?state=pending");
            if (generation !== version) return;
            $("#latest").innerHTML =
                rows
                    .slice(0, 5)
                    .map(
                        (i) =>
                            `<a class="line" href="#reviews/${esc(i.id)}">${badge(i)}<strong class="truncate">${esc(i.title)}</strong><span class="truncate" style="flex:1">${esc(i.body)}</span><time>${date(i.sent)}</time></a>`,
                    )
                    .join("") || empty("check", "已处理完毕", "新的审核提醒会出现在这里");
        }
    } catch (e) {
        if (!$("#app").hidden) toast((e as Error).message);
        else {
            $("#login").hidden = false;
            if ((e as Error).message !== "请重新登录") $("#problem").textContent = (e as Error).message;
        }
    }
}
document.querySelectorAll<HTMLElement>("[data-icon]").forEach((el) => (el.outerHTML = icon(el.dataset.icon!)));
setTheme();
sessionStorage.removeItem("admin_secret");
document.addEventListener("submit", async (e) => {
    const form = e.target as HTMLFormElement;
    if (!["entry", "prefs"].includes(form.id)) return;
    e.preventDefault();
    const button = form.querySelector("button.primary")!;
    try {
        button.setAttribute("disabled", "");
        if (form.id === "entry") {
            $("#problem").textContent = "";
            await api("login", "POST", undefined, $<HTMLInputElement>("#secret").value.trim());
            form.reset();
        } else {
            const data = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, Number(v)]));
            const { days, count } = summary.settings;
            if (
                ((data.days && (!days || data.days < days)) || (data.count && (!count || data.count < count))) &&
                !(await confirmDialog("缩短保留期？", "下一次清理将永久删除超出范围的聊天记录。"))
            )
                return;
            await api("settings", "POST", data);
            toast("设置已保存");
        }
        await render();
    } catch (e) {
        if (form.id === "entry") $("#problem").textContent = (e as Error).message;
        else toast((e as Error).message);
    } finally {
        button.removeAttribute("disabled");
    }
});
document.addEventListener("click", async (e) => {
    if ((e.target as HTMLElement).closest("nav a, aside .brand")) $("#app").classList.remove("open");
    const el = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-action]");
    if (!el) return;
    const { action, id } = el.dataset;
    const field = $<HTMLInputElement>("#secret");
    try {
        el.disabled = true;
        switch (action) {
            case "menu":
                $("#app").classList.toggle("open");
                return;
            case "reveal":
                field.type = field.type === "password" ? "text" : "password";
                el.setAttribute("aria-label", field.type === "password" ? "显示密钥" : "隐藏密钥");
                return;
            case "theme":
                localStorage.setItem("theme", theme() === "dark" ? "light" : "dark");
                setTheme();
                return;
            case "logout":
                await api("logout", "POST");
                location.replace("/");
                return;
            case "setup":
                await api("setup", "POST");
                break;
            case "subscribe":
                await subscribe(summary.pushKey!);
                break;
            case "remove":
                if (!(await confirmDialog("取消订阅？", "这台设备将停止接收审核通知。"))) return;
                await unsubscribe(id!);
                break;
            case "test":
                await api("devices/" + id + "/test", "POST");
                toast("已发送测试通知");
                return;
            case "back":
                if (location.hash.includes("/")) location.hash = "reviews";
                else $(".inbox").classList.remove("viewing");
                return;
            case "init":
                if (
                    !(await confirmDialog(
                        "重新注册机器人？",
                        "将更新 Webhook、命令菜单并清理已停用群组的验证禁言。",
                    ))
                )
                    return;
                await api("init", "POST");
                toast("初始化完成");
            case "status": {
                const status = await api("status?verification=1");
                $("#result").hidden = false;
                $("#result").textContent = JSON.stringify(status, null, 2);
                return;
            }
        }
        await render();
    } catch (e) {
        toast((e as Error).message);
    } finally {
        el.disabled = false;
    }
});
window.addEventListener("hashchange", render);
window.addEventListener(
    "stats",
    () =>
        void api<Summary>("summary")
            .then((s) => {
                summary = s;
                navigation("reviews");
            })
            .catch(() => {}),
);
if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => toast("推送服务注册失败"));
    navigator.serviceWorker.addEventListener("message", (e) => {
        if (e.data?.hash === location.hash) void render();
        else if (e.data?.hash) location.hash = e.data.hash;
    });
}
void render();
