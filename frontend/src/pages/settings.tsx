import { Libraries } from "@/components/libraries";
import { useState } from "react";
import { createPortal } from "react-dom";
import { RefreshCw, ShieldCheck, Radio, Cpu } from "lucide-react";
import { toast } from "sonner";
import { api, type Summary, type BotStatus } from "@/lib/api";
import { Tabs } from "radix-ui";
import { features, settingLimits, textLimits, type BotProfile, type Overrides } from "../../../shared/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Confirm, useTask } from "@/components/common";

type Props = { tools: HTMLDivElement | null; summary: Summary; refresh: () => Promise<void> };
type Prefs = Summary["settings"];
const fields = [
  ["days", "保留天数", "聊天记录和话题记忆共用保留期，0 表示不限。", settingLimits.days, "天"],
  ["count", "每群消息上限", "超限时从最早的消息开始清理，0 表示不限。", settingLimits.count, "条"],
  ["cooldown", "自动答疑间隔", "按话题单独计时，直接 @ 机器人可跳过。", settingLimits.cooldown, "秒"],
  [
    "replyThreshold",
    "自动答疑阈值",
    "未被 @ 时，问题置信度达到此值才会回答。",
    settingLimits.replyThreshold,
    "%",
  ],
  [
    "adThreshold",
    "广告审核阈值",
    "广告或诈骗达到此值进入待审，删除和封禁仍需确认。",
    settingLimits.adThreshold,
    "%",
  ],
] as const;
export function Connection({ bot, refresh }: { bot: BotProfile; refresh: Props["refresh"] }) {
  const { busy, run } = useTask();
  const [status, setStatus] = useState<BotStatus>();
  const { info, commands, verification: v } = status ?? {};
  async function check() {
    setStatus(await api<BotStatus>("status?verification=1&bot=" + bot.id));
  }
  return (
    <>
      <h1 className="mb-6">连接状态</h1>{" "}
      <section className="setting-group">
        <div className="setting-row">
          <div>
            <h3>Telegram Webhook 和命令</h3>
            <p className="break-all">
              {bot.name} · ID {bot.id}
            </p>
            <p>注册 Webhook 后，按当前启用的命令同步菜单，并解除已停用群组的验证禁言。</p>
          </div>
          <div className="flex flex-wrap gap-2 max-sm:[&_button]:px-2.5">
            <Button disabled={busy} variant="outline" onClick={() => run(check)}>
              <RefreshCw />
              查询状态
            </Button>
            <Confirm
              title="重新初始化当前 Bot？"
              description="将使用配置的回调域名注册 Webhook，同步命令并清理已关闭验证的群组。"
              action="确认初始化"
              onConfirm={() =>
                run(async () => {
                  await api("init?bot=" + bot.id, "POST");
                  toast.success("初始化完成");
                  await refresh();
                  await check();
                })
              }
            >
              <Button disabled={busy}>初始化机器人</Button>
            </Confirm>
          </div>
        </div>

        {status && info && (
          <div className="space-y-2 py-4 text-sm leading-6 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center gap-2">
              <Radio size={16} />
              {bot.name}
              <Badge variant="outline">{info.configured ? "Webhook 已配置" : "未配置 Webhook"}</Badge>
              待接收 {info.pending_update_count} 条
            </div>
            <p>命令　{commands?.map((c) => "/" + c.command).join("　")}</p>
            <p className="break-all">订阅　{info.allowed_updates?.join(" · ") || "默认"}</p>
            {v && (
              <p>
                入群验证　{v.ready} / {v.configured} 个群组就绪
              </p>
            )}
            {v?.publicGroups?.map((g) => (
              <p key={g.username} className="flex flex-wrap items-center gap-2">
                <ShieldCheck size={15} />@{g.username} · {g.canDeleteMessages ? "有删除权限" : "缺少删除权限"}
              </p>
            ))}
            {info.last_error_message && (
              <p className="text-destructive">最近错误　{info.last_error_message}</p>
            )}
          </div>
        )}
      </section>
    </>
  );
}

const sections = ["功能", "AI 与审核", "欢迎验证"];
export function Settings({
  tools,
  summary: s,
  refresh,
  libraries,
  bot,
  group,
}: Props & {
  libraries?: boolean;
  bot?: BotProfile;
  group?: string;
}) {
  const { busy, run } = useTask();
  const [confirm, setConfirm] = useState<Partial<Prefs>>();
  const [draft, setDraft] = useState<Partial<Prefs>>({});
  const [changes, edit] = useState<Overrides>();
  const base = bot && group ? (bot.groups[group] ?? {}) : {};
  const patch = changes ?? base;
  const values = { ...s.settings, ...bot?.rules, ...patch, ...draft };
  const dirty = !!changes || Object.keys(draft).length > 0;
  function reset() {
    edit(undefined);
    setDraft({});
  }
  function update<K extends keyof Prefs>(key: K, value: Prefs[K]) {
    if (bot) edit({ ...patch, [key]: value });
    else setDraft({ ...draft, [key]: value });
  }
  function inheritance(key: keyof Prefs) {
    if (!group) return null;
    if (!Object.hasOwn(patch, key))
      return <span className="ml-2 text-xs font-normal text-muted-foreground">跟随 Bot</span>;
    return (
      <button
        type="button"
        className="ml-2 py-1 text-xs font-normal text-primary"
        onClick={(e) => {
          e.preventDefault();
          const next = { ...patch };
          delete next[key as keyof Overrides];
          edit(next);
        }}
      >
        恢复跟随
      </button>
    );
  }
  function field(name: keyof typeof textLimits, label: string, rows = 0, placeholder = "") {
    const props = {
      value: values[name],
      maxLength: textLimits[name],
      placeholder,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        update(name, e.target.value),
    };
    return (
      <label className="block min-w-0 text-sm font-medium">
        {label}
        {inheritance(name)}
        {rows ? (
          <textarea className="editor font-normal" rows={rows} {...props} />
        ) : (
          <Input className="mt-2 font-normal" {...props} />
        )}
      </label>
    );
  }
  function numeric(from: number, to?: number) {
    return fields.slice(from, to).map(([k, t, h, max, unit]) => (
      <label className="setting-row numeric" key={k}>
        <span>
          <b className="text-[15px] font-medium">{t}</b>
          <span className="hint">
            {h}
            {inheritance(k)}
          </span>
        </span>
        <span className="flex items-center gap-3 text-sm">
          <Input
            className="w-20 text-right font-medium text-primary tabular-nums sm:w-24"
            aria-label={t}
            type="number"
            inputMode="numeric"
            min={0}
            max={max}
            value={Number.isNaN(values[k]) ? "" : values[k]}
            onChange={(e) => update(k, e.target.valueAsNumber)}
            required
          />
          {unit}
        </span>
      </label>
    ));
  }
  function save(prefs: Partial<Prefs>) {
    void run(async () => {
      if (bot) {
        const result = await api<{ released: boolean }>("bots/" + bot.id, "PUT", {
          version: bot.version,
          group,
          rules: patch,
        });
        if (!result.released) toast.warning("设置已保存，部分禁言未解除。请检查管理员权限并重新初始化。");
      } else await api("settings", "POST", prefs);
      await refresh();
      reset();
      toast.success("设置已保存");
    });
  }
  function submit() {
    const prefs = values;
    for (const [k, label, , max] of fields) {
      if (!Number.isSafeInteger(prefs[k]) || prefs[k] < 0 || prefs[k] > max) {
        toast.error(`${label}需要是 0 到 ${max} 之间的整数`);
        return;
      }
    }
    for (const key of ["welcome", "verify", "verified"] as const) {
      if (prefs[key].split("{user}").length !== 2) {
        toast.error("请在每条欢迎消息中保留一个 {user}");
        return;
      }
    }
    const names = new Set<string>();
    if (libraries)
      for (const lib of prefs.libraries) {
        if (!lib.name.trim() || !lib.repo.trim() || !lib.branch.trim())
          return void toast.error("请填写知识库名称、仓库和分支");
        if (names.has(lib.name.trim())) return void toast.error("知识库名称不能重复");
        if (!lib.groups.length) return void toast.error(`请为「${lib.name}」选择至少一个群组`);
        names.add(lib.name.trim());
      }
    const { days, count } = s.settings;
    if ((prefs.days && (!days || prefs.days < days)) || (prefs.count && (!count || prefs.count < count)))
      return setConfirm(draft);
    save(draft);
  }
  return (
    <div className={bot ? "" : "wrap manage"}>
      {bot ? (
        <>
          <p className="lead">
            {group
              ? "未单独设置的选项跟随 Bot。修改只对本群生效。"
              : "应用于当前 Bot 的所有白名单群组，单独设置过的选项除外。"}
          </p>
          {group && (Object.keys(patch).length > 0 || Object.keys(base).length > 0) && (
            <Button
              variant="outline"
              className="mb-5"
              disabled={!Object.keys(patch).length}
              onClick={() => edit({})}
            >
              {Object.keys(patch).length ? "恢复全部跟随 Bot" : "保存后跟随 Bot"}
            </Button>
          )}
          <Tabs.Root defaultValue={sections[0]}>
            <Tabs.List aria-label="规则分类" className="segments mb-5 sm:w-[22rem]">
              {sections.map((label) => (
                <Tabs.Trigger key={label} value={label}>
                  {label}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            <Tabs.Content value={sections[0]}>
              <section className="setting-group">
                {(Object.keys(features) as (keyof typeof features)[]).map((key) => {
                  const own = patch.switches?.[key] !== undefined;
                  const checked = patch.switches?.[key] ?? bot.rules.switches[key];
                  return (
                    <div key={key} className="flex items-center gap-2">
                      <label className="flex min-h-16 flex-1 cursor-pointer items-center justify-between gap-3 py-3">
                        <span>
                          {features[key]}
                          {group && (
                            <span className="block text-xs text-muted-foreground">
                              {own ? "仅此群" : "跟随 Bot"}
                            </span>
                          )}
                        </span>
                        <input
                          className="switch"
                          type="checkbox"
                          role="switch"
                          checked={checked}
                          onChange={() => {
                            const switches = { ...patch.switches, [key]: !checked };
                            if (group && !checked === bot.rules.switches[key]) delete switches[key];
                            edit({ ...patch, switches });
                          }}
                        />
                      </label>
                    </div>
                  );
                })}
              </section>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                入群验证需要超级群组和限制成员权限。关闭后将尝试解除待验证成员的禁言。
              </p>
            </Tabs.Content>
            <Tabs.Content value={sections[1]}>
              <section className="setting-group">
                <div className="setting-row">
                  <div>
                    <h3>审核与答疑模型</h3>
                    <p>
                      {s.defaultModel
                        ? "未设置 OPENAI_MODEL，使用默认模型。"
                        : "由 Worker 的 OPENAI_MODEL 指定。"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-sm font-semibold [overflow-wrap:anywhere]">
                    <Cpu size={16} />
                    {s.model}
                  </div>
                </div>
                {numeric(2)}
              </section>
              <div className="setting-group mt-5 space-y-5 divide-y-0 py-5">
                {field("instructions", "答疑提示词", 5)}
                {field("classification", "分类提示词", 4)}
                <p className="text-sm leading-6 text-muted-foreground">
                  分类只读取当前消息。答疑可参考同一话题的历史，按发送者别名区分不同成员。
                </p>
              </div>
            </Tabs.Content>
            <Tabs.Content value={sections[2]} className="setting-group space-y-5 divide-y-0 py-5">
              <h2>欢迎与验证</h2>
              <p className="text-sm leading-6 text-muted-foreground">
                前三条消息各保留一个 <code className="text-primary">{"{user}"}</code>
                ，发送时会自动提及新成员。
              </p>
              {field("welcome", "普通欢迎", 3)}
              {field("verify", "邀请验证", 5)}
              {field("verified", "验证后欢迎", 4)}
              <div className="grid gap-5 sm:grid-cols-2">
                {field("button", "验证按钮")}
                {field("success", "验证成功提示")}
                {field("onlyMember", "非本人点击", 3)}
                {field("unavailable", "验证不可用", 3)}
              </div>
            </Tabs.Content>
          </Tabs.Root>
        </>
      ) : libraries ? (
        <>
          <h1>共享知识库</h1>
          <p className="lead">先配置知识库和可用群组，再到各 Bot 的「知识库」中授权。两项都满足才能检索。</p>
          <Libraries
            libraries={values.libraries}
            groups={s.groups}
            dirty={dirty}
            onChange={(libraries) => setDraft({ ...draft, libraries })}
          />
        </>
      ) : (
        <>
          <h1>系统设置</h1>
          <p className="lead">控制台的共用设置。审核、答疑和入群规则在各 Bot 下管理。</p>
          <h2 className="mt-7 mb-2 px-1">消息保留</h2>
          <div className="setting-group">{numeric(0, 2)}</div>
          <p className="mt-4 text-sm text-muted-foreground">
            每 15 分钟清理一次。缩短保留范围会清除超限记录。
          </p>
          <h2 className="mt-7 mb-2 px-1">审核推送</h2>
          <div className="setting-group space-y-5 divide-y-0 py-5">
            {field("pushTitle", "待审通知标题")}
            {field("pushBody", "通知正文", 2)}
          </div>
        </>
      )}
      {tools &&
        createPortal(
          <>
            {dirty && (
              <Button type="button" variant="ghost" disabled={busy} onClick={reset}>
                撤销更改
              </Button>
            )}
            <Button disabled={busy || !dirty} onClick={submit}>
              保存设置
            </Button>
          </>,
          tools,
        )}
      <AlertDialog
        open={!!confirm}
        onOpenChange={(o) => {
          if (!o) setConfirm(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>缩短保留范围？</AlertDialogTitle>
            <AlertDialogDescription>下次自动清理会永久删除超出新范围的聊天记录。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => confirm && save(confirm)}>
              确认保存
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
