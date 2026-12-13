export function renderAdminPageHtml(): string {
  return `
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Telegram Bot 设置 · Cloudflare Workers</title>
  <style>
    * { box-sizing: border-box }
    body {
      margin: 0; min-height: 100svh; padding: 40px 16px;
      display: grid; place-items: center;
      font: 15px/1.6 "Avenir Next", "PingFang SC", "Microsoft YaHei", sans-serif;
      color: #142f4f;
      background: radial-gradient(ellipse at top, #ddecff, transparent 70%), #f3f8ff;
    }
    main { width: min(100%, 552px); min-width: 0 }
    article {
      overflow: hidden; border-radius: 26px; background: white;
      box-shadow: 0 24px 65px -24px #305e9e40, 0 3px 10px #31567f0a;
    }
    .sky { display: block; width: 100%; margin-bottom: -1px }
    form { padding: 26px 40px 36px }
    header, .actions, label, button, footer, .field { display: flex; align-items: center; gap: 9px }
    header { justify-content: space-between }
    h1 { font-size: clamp(21px, 5vw, 28px); letter-spacing: -.6px; margin: 0; line-height: 1.35 }
    #state {
      flex-shrink: 0; display: flex; align-items: center; gap: 7px; border-radius: 20px;
      padding: 4px 11px; font-size: 12px; font-weight: 600; color: #536880; background: #eff4f9;
    }
    #state::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor }
    #state[data-kind="ok"] { color: #00785d; background: #e1faf2 }
    #state[data-kind="error"] { color: #bb3b44; background: #ffeff0 }
    #state[data-kind="busy"] { color: #0869bd; background: #e6f3ff }
    p { margin: 8px 0 26px; color: #5f7289; font-size: 14px; text-wrap: balance }
    label { font-size: 14px; font-weight: 600; margin-bottom: 8px }
    .field { border: 1px solid #ccd9e7; border-radius: 12px; color: #69829e; padding-left: 15px }
    .field:focus-within { border-color: #1489ec; box-shadow: 0 0 0 3px #1489ec1c }
    input {
      flex: 1; min-width: 0; height: 50px; border: 0; outline: none;
      color: #142f4f; font: inherit; font-size: 16px; background: transparent;
    }
    input::placeholder { color: #7c8fa7; font-size: 14px }
    .icon {
      width: 19px; height: 19px; fill: none; stroke: currentColor;
      stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
    }
    .actions { margin-top: 22px; gap: 12px }
    button {
      font: inherit; font-weight: 600; color: #1c5485; background: white;
      cursor: pointer; justify-content: center; border: 1px solid #d2dfed;
      border-radius: 12px; height: 48px; padding: 0; flex: 2;
      transition: background-color .18s, transform .18s;
    }
    button:hover { background: #f1f8ff }
    button:active { transform: translateY(1px) }
    button:disabled { opacity: .6; cursor: wait }
    #reveal { flex: none; width: 46px; border: none; color: inherit; height: 44px }
    #reveal[aria-pressed=false] line { display: none }
    #initBtn {
      flex: 3; background: #087ce0; border: none; color: white;
      box-shadow: inset 0 1px 0 #ffffff40, 0 4px 10px #057dd62b;
    }
    #initBtn:hover { background: #076dc6 }
    #status { font-size: 14px; color: #466482 }
    #status:not(:empty) { margin-top: 20px }
    details { margin-top: 12px; font-size: 14px }
    summary { cursor: pointer; color: #126ab3 }
    pre {
      padding: 16px; max-height: 280px; overflow: auto; margin: 8px 0 0;
      background: #f3f7fc; border-radius: 12px; font-size: 12px;
      white-space: pre-wrap; overflow-wrap: anywhere;
    }
    footer { justify-content: center; color: #607896; margin-top: 22px; font-size: 13px; font-weight: 500 }
    @media (max-width: 520px) {
      form { padding: 20px 22px 26px }
      .actions { gap: 8px }
      button { font-size: 14px; gap: 5px }
      #state { padding: 4px 8px }
    }
    @media (max-width: 355px) {
      form { padding: 18px 16px 24px }
      h1 { font-size: 18px }
      header { flex-wrap: wrap }
      .field { padding-left: 10px; gap: 5px }
      input::placeholder { font-size: 13px }
      .actions { flex-direction: column }
      .actions button, #initBtn { width: 100%; flex: auto }
    }
  </style>
</head>
<body>
  <main>
    <article>
      <svg class="sky" viewBox="0 0 552 182" aria-hidden="true">
        <defs>
          <linearGradient id="blue" x2="0" y2="1">
            <stop stop-color="#3d9bfa"/><stop offset="1" stop-color="#bce9ff"/>
          </linearGradient>
          <linearGradient id="fold" x2=".2" y2="1">
            <stop stop-color="white"/><stop offset="1" stop-color="#d1eaff"/>
          </linearGradient>
          <path id="star" d="M0-7Q0 0 6 0Q0 0 0 7Q0 0-6 0Q0 0 0-7" fill="white"/>
        </defs>
        <path fill="url(#blue)" d="M0 0h552v182H0z"/>
        <g fill="#fff" opacity=".8">
          <use href="#star" x="89" y="48"/><use href="#star" x="364" y="76"/>
          <use href="#star" transform="translate(204 27) scale(.7)"/>
          <circle cx="128" cy="34" r="1.6"/><circle cx="390" cy="39" r="1.8"/>
          <circle cx="338" cy="94" r="1.4"/><circle cx="179" cy="65" r="1.8"/>
        </g>
        <path fill="#ffffff66" d="M0 87q12-13 28-13a36 36 0 0 1 67 17q24-4 32 19H0M375 122q8-23 35-20a32 32 0 0 1 47-23 54 54 0 0 1 95-17v76z"/>
        <path fill="#a6d8ff" d="M0 156l138-39 62 19 50-11 98 15 68-27 136 28v41H0z"/>
        <path fill="#7cbbf7" d="M0 143l65-19 77 22 38-9 92 25 107-29 35 4 77-26 61 16v55H0z"/>
        <path d="M-8 113C62 58 168 160 186 105C197 65 125 91 170 116Q197 132 258 99"
          fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="6 7"/>
        <g stroke-linejoin="round" stroke-width="3">
          <path fill="#529aeb" stroke="#529aeb" d="M262 86l7 32 75-84z"/>
          <path fill="#a9d4ff" stroke="#a9d4ff" d="M268 117l21-18 56-66z"/>
          <path fill="white" stroke="white" d="M222 74l123-42-83 55z"/>
          <path fill="#86bffb" d="M262 87l6 30 6-26 71-59z"/>
          <path fill="url(#fold)" stroke="#eaf7ff" d="M274 91l71-59-23 91z"/>
        </g>
        <path fill="#e1f4ff" d="M0 98a53 53 0 0 1 76 31q44-13 66 28l39 25H0M552 83a65 65 0 0 0-65 44q-29-8-48 16-42-4-74 39h187"/>
        <path fill="white" d="M0 119q31-3 52 29 43-12 67 17 43-13 77 7 98-9 153 1 53-24 91-16 31-26 62-15 13-37 50-35v75H0z"/>
      </svg>
      <form>
        <header>
          <h1>Telegram Bot 设置</h1>
          <span id="state">待验证</span>
        </header>
        <p>初始化 D1 数据表，设置 Webhook 并同步命令。</p>
        <label for="adminSecret">管理密钥</label>
        <div class="field">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v2"/>
          </svg>
          <input id="adminSecret" type="password" placeholder="请输入 ADMIN_SECRET" autocomplete="current-password" required>
          <button id="reveal" type="button" aria-label="显示密钥" aria-pressed="false">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M2 12Q12-3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/><line x1="3" y1="3" x2="21" y2="21"/>
            </svg>
          </button>
        </div>
        <div class="actions">
          <button id="initBtn" type="submit">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 10-13h-8z"/></svg>
            初始化机器人
          </button>
          <button id="refresh" type="button">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 0 1 15-6l3 3m0-6v6h-6m6 5a9 9 0 0 1-15 6l-3-3m0 6v-6h6"/></svg>
            查询状态
          </button>
        </div>
        <div id="status" role="status"></div>
        <details hidden>
          <summary>查看 Webhook 和命令详情</summary>
          <pre id="result"></pre>
        </details>
      </form>
    </article>
    <footer>
      <svg width="28" height="16" viewBox="0 0 40 22" aria-hidden="true">
        <path fill="#f48120" d="M1 20a6 6 0 0 1 6-7 5 5 0 0 1 6-6 10 10 0 0 1 19 5l-3 5H13l15 1-1 2z"/>
        <path fill="#ffab41" d="M29 20l1-3 8-1-7-.5 2-5Q40 12 40 20z"/>
      </svg>
      Cloudflare Workers
    </footer>
  </main>
  <script>
    const form = document.querySelector("form");
    const input = document.getElementById("adminSecret");
    const reveal = document.getElementById("reveal");
    const initBtn = document.getElementById("initBtn");
    const refresh = document.getElementById("refresh");
    const state = document.getElementById("state");
    const status = document.getElementById("status");
    const details = document.querySelector("details");
    const result = document.getElementById("result");
    const storageKey = "admin_secret";

    function show(kind, label, message) {
      state.dataset.kind = kind;
      state.textContent = label;
      status.textContent = message;
    }

    reveal.onclick = () => {
      input.type = input.type === "password" ? "text" : "password";
      reveal.setAttribute("aria-pressed", String(input.type === "text"));
    };

    input.oninput = () => {
      sessionStorage.removeItem(storageKey);
      details.hidden = true;
      result.textContent = "";
      show("", "待验证", "");
    };

    async function run(init) {
      const secret = input.value.trim();
      if (!secret) {
        input.focus();
        return show("error", "待验证", "请输入管理密钥。");
      }
      initBtn.disabled = refresh.disabled = input.readOnly = true;
      details.hidden = true;
      show("busy", "处理中", init ? "正在初始化机器人…" : "正在查询状态…");
      let initialized = false;
      async function request(path, method) {
        const res = await fetch(path, { method, headers: { "x-admin-auth": secret } });
        if (res.status === 401) {
          sessionStorage.removeItem(storageKey);
          throw new Error("密钥验证失败，请检查 ADMIN_SECRET。");
        }
        if (!res.ok) throw new Error("请求失败（HTTP " + res.status + "），请检查 Worker 配置。");
        return res.json();
      }
      try {
        if (init) {
          await request("/admin/init", "POST");
          initialized = true;
          show("busy", "查询中", "初始化完成，正在查询状态…");
        }
        const bots = await request("/admin/status", "GET");
        sessionStorage.setItem(storageKey, secret);
        if (!bots.length) return show("error", "未配置", "未发现机器人，请先配置 TELEGRAM_BOT_TOKENS。");
        const ready = bots.filter(bot => bot.info.url).length;
        show("ok", "已验证", (init ? "初始化完成。" : "") + ready + " / " + bots.length + " 个机器人已设置 Webhook。");
        result.textContent = JSON.stringify(bots, null, 2);
        details.hidden = false;
      } catch (error) {
        show("error", "操作失败", (initialized ? "初始化完成，但查询状态失败。" : "") + error.message);
      } finally {
        initBtn.disabled = refresh.disabled = input.readOnly = false;
      }
    }

    form.onsubmit = event => {
      event.preventDefault();
      run(true);
    };
    refresh.onclick = () => run(false);
    input.value = sessionStorage.getItem(storageKey) || "";
    if (input.value) run(false);
  </script>
</body>
</html>
`;
}
