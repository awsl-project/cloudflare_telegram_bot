import { useState, type FormEvent } from "react";
import { RefreshCw, ShieldCheck, Radio, Cpu } from "lucide-react";
import { toast } from "sonner";
import { api, type Summary, type BotStatus } from "@/lib/api";
import { settingLimits } from "../../../shared/admin";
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

type Props = { summary: Summary; refresh: () => Promise<void> };
type Prefs = Summary["settings"];
const fields = [
  ["days", "保留天数", "D1 聊天记录的最长保留时间，0 表示不限。", settingLimits.days, "天"],
  ["count", "每群消息上限", "超限时从最早的消息开始清理，0 表示不限。", settingLimits.count, "条"],
  ["cooldown", "自动答疑间隔", "仅影响没有 @ 机器人的主动回复。", settingLimits.cooldown, "秒"],
] as const;

export function Settings({ summary: s, refresh }: Props) {
  const { busy, run } = useTask();
  const [status, setStatus] = useState<BotStatus[]>();
  const [confirm, setConfirm] = useState<Prefs>();
  async function check() {
    setStatus(await api<BotStatus[]>("status?verification=1"));
  }
  function save(prefs: Prefs) {
    void run(async () => {
      await api("settings", "POST", prefs);
      await refresh();
      toast.success("设置已保存");
    });
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const prefs = {
      days: Number(f.get("days")),
      count: Number(f.get("count")),
      cooldown: Number(f.get("cooldown")),
    };
    const { days, count } = s.settings;
    if ((prefs.days && (!days || prefs.days < days)) || (prefs.count && (!count || prefs.count < count)))
      return setConfirm(prefs);
    save(prefs);
  }
  return (
    <div className="wrap manage">
      <h1>系统设置</h1>
      <p className="lead">管理 Telegram 连接、聊天记录保留策略和自动答疑。</p>
      <section className="border-t">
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
              <Badge variant="outline">{info.url ? "Webhook 已配置" : "未配置 Webhook"}</Badge>待接收{" "}
              {info.pending_update_count} 条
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
      <div className="setting-row border-y">
        <div>
          <h3>对话模型</h3>
          <p>通过 Worker 环境变量管理。</p>
        </div>
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Cpu size={16} />
          {s.model}
        </div>
      </div>
      <form onSubmit={submit} key={JSON.stringify(s.settings)}>
        {fields.map(([k, t, h, max, unit]) => (
          <label className="setting-row border-b" key={k}>
            <span>
              <b className="text-sm">{t}</b>
              <span className="hint">{h}</span>
            </span>
            <span className="flex items-center gap-3 text-sm">
              <Input
                name={k}
                className="w-32 tabular-nums"
                aria-label={t}
                type="number"
                min={0}
                max={max}
                defaultValue={s.settings[k]}
                required
              />
              {unit}
            </span>
          </label>
        ))}
        <div className="setting-row">
          <p>每 15 分钟清理一次。缩短保留期会清除超限的历史记录。</p>
          <Button disabled={busy}>保存设置</Button>
        </div>
      </form>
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
