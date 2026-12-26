import { useState } from "react";
import { createPortal } from "react-dom";
import { RefreshCw, ShieldCheck, Radio, Cpu } from "lucide-react";
import { toast } from "sonner";
import { api, type Summary, type BotStatus } from "@/lib/api";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { settingLimits, textLimits } from "../../../shared/admin";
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
import { Confirm, Empty, useTask } from "@/components/common";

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
const sections = ["常规", "AI 与审核", "知识库", "消息文案"];

export function Settings({ tools, summary: s, refresh }: Props) {
  const { busy, run } = useTask();
  const [status, setStatus] = useState<BotStatus[]>();
  const [confirm, setConfirm] = useState<Prefs>();
  const [draft, setDraft] = useState<Partial<Prefs>>({});
  const values = { ...s.settings, ...draft };
  const dirty = Object.keys(draft).length > 0;
  function field(name: keyof typeof textLimits, label: string, rows = 0, placeholder = "") {
    const props = {
      value: values[name],
      maxLength: textLimits[name],
      placeholder,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setDraft({ ...draft, [name]: e.target.value }),
    };
    return (
      <label className="block min-w-0 text-sm font-medium">
        {label}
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
      <label className="setting-row" key={k}>
        <span>
          <b className="text-sm">{t}</b>
          <span className="hint">{h}</span>
        </span>
        <span className="flex items-center gap-3 text-sm">
          <Input
            className="w-24 text-right tabular-nums"
            aria-label={t}
            type="number"
            min={0}
            max={max}
            value={Number.isNaN(values[k]) ? "" : values[k]}
            onChange={(e) => setDraft({ ...draft, [k]: e.target.valueAsNumber })}
            required
          />
          {unit}
        </span>
      </label>
    ));
  }
  async function check() {
    setStatus(await api<BotStatus[]>("status?verification=1"));
  }
  function save(prefs: Prefs) {
    void run(async () => {
      await api("settings", "POST", prefs);
      await refresh();
      setDraft({});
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
    const { days, count } = s.settings;
    if ((prefs.days && (!days || prefs.days < days)) || (prefs.count && (!count || prefs.count < count)))
      return setConfirm(prefs);
    save(prefs);
  }
  return (
    <div className="wrap manage">
      <h1>系统设置</h1>
      <p className="lead">设置对所有机器人生效。群组的功能开关由各自的白名单控制。</p>
      <Tabs defaultValue={sections[0]} className="gap-0">
        <TabsList className="mb-5 w-full rounded-full bg-foreground/8 sm:w-fit">
          {sections.map((label) => (
            <TabsTrigger key={label} value={label} className="rounded-full px-1 text-[13px] sm:px-5">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={sections[0]}>
          <section className="setting-group">
            <div className="setting-row">
              <div>
                <h3>Webhook 和命令</h3>
                <p>注册 Webhook 后，按当前启用的命令同步菜单，并解除已停用群组的验证禁言。</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy} variant="outline" onClick={() => run(check)}>
                  <RefreshCw />
                  查询状态
                </Button>
                <Confirm
                  title="重新初始化机器人？"
                  description="将使用当前域名注册 Webhook，同步命令并清理已关闭验证的群组。"
                  action="确认初始化"
                  onConfirm={() =>
                    run(async () => {
                      await api("init", "POST");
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
            {status?.length === 0 && <Empty text="没有可用的机器人" />}
            {status?.map(({ info, commands, verification: v }, i) => (
              <div key={i} className="mb-4 space-y-2 rounded-lg bg-muted p-5 text-sm leading-6">
                <div className="flex flex-wrap items-center gap-2">
                  <Radio size={16} />
                  机器人 {i + 1}
                  <Badge variant="outline">
                    {info.url ? "Webhook 已配置" : "未配置 Webhook"}
                  </Badge>待接收 {info.pending_update_count} 条
                </div>
                <p>命令　{commands.map((c) => "/" + c.command).join("　")}</p>
                <p className="break-all">订阅　{info.allowed_updates?.join(" · ") || "默认"}</p>
                {v && (
                  <p>
                    入群验证　{v.ready} / {v.configured} 个群组就绪
                  </p>
                )}
                {v?.publicGroups?.map((g) => (
                  <p key={g.username} className="flex flex-wrap items-center gap-2">
                    <ShieldCheck size={15} />@{g.username} ·{" "}
                    {g.canDeleteMessages ? "有删除权限" : "缺少删除权限"}
                  </p>
                ))}
                {info.last_error_message && (
                  <p className="text-destructive">最近错误　{info.last_error_message}</p>
                )}
              </div>
            ))}
          </section>
          <h2 className="mt-7 mb-2 px-1">消息保留</h2>
          <div className="setting-group">{numeric(0, 2)}</div>
          <p className="mt-4 text-sm text-muted-foreground">
            每 15 分钟清理一次。缩短保留范围会清除超限记录。
          </p>
        </TabsContent>
        <TabsContent value={sections[1]}>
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
        </TabsContent>
        <TabsContent value={sections[2]} className="setting-group space-y-6 divide-y-0 py-5">
          <div>
            <h2>项目文档与 Issues</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              填写公开 GitHub 仓库和文档目录。机器人会递归索引 Markdown 文件，每 15 分钟检查更新。
            </p>
          </div>
          <div className="grid gap-5 sm:grid-cols-[2fr_1fr]">
            {field("repo", "GitHub 仓库", 0, "owner/repository")}
            {field("branch", "分支", 0, "main")}
          </div>
          {field("docs", "文档目录", 0, "留空使用仓库根目录")}
          {field("wiki", "Wiki 公开地址", 0, "https://docs.example.com/guide/")}
          <div className="setting-row border-t">
            <p>留空 Wiki 地址可关闭文档检索。手动同步使用已保存的设置。</p>
            <Button
              type="button"
              variant="outline"
              disabled={busy || dirty || !s.settings.wiki}
              onClick={() =>
                run(async () => {
                  const { total, remaining } = await api<{ total: number; remaining: number }>(
                    "wiki/sync",
                    "POST",
                  );
                  if (!total) return void toast.warning("未找到文档，请检查目录");
                  toast.success(
                    remaining
                      ? `已同步 ${total - remaining} / ${total} 篇，余下文档将自动同步`
                      : `已同步 ${total} 篇文档`,
                  );
                })
              }
            >
              <RefreshCw />
              同步文档
            </Button>
          </div>
        </TabsContent>
        <TabsContent value={sections[3]} className="setting-group mt-5 space-y-5 divide-y-0 py-5">
          <h2>欢迎与验证</h2>
          <p className="text-sm leading-6 text-muted-foreground">
            前三条消息各保留一个 <code className="text-primary">{"{user}"}</code>，发送时会自动提及新成员。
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
          <h2 className="border-t pt-6">Web Push</h2>
          {field("pushTitle", "待审通知标题")}
          {field("pushBody", "通知正文", 2)}
        </TabsContent>
      </Tabs>
      {tools &&
        createPortal(
          <>
            {dirty && (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setDraft({})}>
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
