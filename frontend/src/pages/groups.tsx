import { tr } from "@/lib/i18n";
import { GroupEditor } from "./configuration";
import { useState } from "react";
import { refreshDays, enabledFeatures } from "../../../shared/admin";
import type { BotProfile } from "../../../shared/admin";
import { ChevronRight, Check, CircleMinus, Pencil, Radio, RefreshCw, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { groupFeatures, groupName, type Group } from "../../../shared/groups";
import { GroupAvatar } from "@/components/group-avatar";
import { Empty, useTask } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, type Summary } from "@/lib/api";

function GroupRow({ group, refresh, bot }: { group: Group; refresh: () => Promise<void>; bot?: BotProfile }) {
  const { id, platform, nickname, flags } = group;
  const [editing, setEditing] = useState(false);
  const { busy, run } = useTask();
  const discord = platform === "discord";
  const features = Object.values(groupFeatures[platform]);
  const name = groupName(group, tr);
  const enabled = bot ? enabledFeatures(bot, group) : [];
  return (
    <div
      className={
        bot
          ? "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-3 has-[form]:grid-cols-1"
          : "grid items-center gap-4 py-5 lg:grid-cols-[minmax(230px,1.15fr)_2fr]"
      }
    >
      <div className="flex min-w-0 items-center gap-3">
        <GroupAvatar group={id} size={36} />
        <div className="min-w-0 flex-1">
          {editing ? (
            <form
              className="flex flex-wrap gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                const next = String(new FormData(e.currentTarget).get("nickname") || "").trim();
                void run(async () => {
                  await api("groups/nickname", "PUT", { id, platform, nickname: next });
                  await refresh();
                  setEditing(false);
                  toast.success(next ? tr("已保存群昵称") : tr("已恢复默认名称"));
                });
              }}
            >
              <Input
                autoFocus
                name="nickname"
                aria-label={tr("群昵称")}
                maxLength={48}
                defaultValue={nickname}
                placeholder={group.title || tr("留空恢复默认名称")}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && !busy) setEditing(false);
                }}
              />
              <Button size="sm" disabled={busy}>
                {tr("保存")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                type="button"
                disabled={busy}
                onClick={() => setEditing(false)}
              >
                {tr("取消")}
              </Button>
            </form>
          ) : (
            <button
              className="flex min-h-8 max-w-full items-center gap-2 text-left font-semibold hover:text-primary"
              aria-label={tr("编辑昵称 ") + name}
              onClick={() => setEditing(true)}
            >
              <span className="truncate" title={name}>
                {name}
              </span>
              <Pencil className="size-3.5 shrink-0 text-primary" />
            </button>
          )}
          <p className="mt-1 text-xs break-all text-muted-foreground">
            {discord ? (
              <>
                {tr("服务器")} {id.split(":")[0]}
                <br />
                {tr("频道")} {id.split(":")[1]}
              </>
            ) : (
              id
            )}
          </p>
        </div>
      </div>
      {bot ? (
        <a
          href={"/bots/" + bot.id + "/groups/" + id}
          className="flex min-h-11 items-center justify-between gap-2 text-sm text-muted-foreground hover:text-primary lg:justify-end"
        >
          <span>{bot.groups[id] ? tr("有单独设置") : tr("跟随 Bot")}</span>
          <ChevronRight size={16} />
        </a>
      ) : (
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          {features.map((f, i) => (
            <span className="flex items-center gap-2" key={tr(f)}>
              {flags[i] ? (
                <Check className="size-4 text-emerald-700 dark:text-emerald-400" aria-label={tr("已开启")} />
              ) : (
                <CircleMinus className="size-4 text-muted-foreground/70" aria-label={tr("未开启")} />
              )}
              {tr(f)}
            </span>
          ))}
        </div>
      )}
      {bot && (
        <p className="col-span-full text-[13px] leading-5 text-muted-foreground">
          {enabled.length ? enabled.map((label) => tr(label)).join(" · ") : tr("未启用群功能")}
        </p>
      )}
    </div>
  );
}

export function Groups({
  summary,
  refresh,
  bot,
}: {
  summary: Summary;
  refresh: () => Promise<void>;
  bot?: BotProfile;
}) {
  const assigned = summary.groups.filter((g) => (bot ? g.bots?.includes(bot.id) : g.platform === "discord"));
  const enabled = bot ? assigned.filter((g) => enabledFeatures(bot, g).length).length : assigned.length;
  const { busy, run } = useTask();
  return (
    <div>
      <h1 className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {tr("群组管理")} <span className="page-count">{bot ? tr("已启用 {0} 个群", enabled) : enabled}</span>
      </h1>
      <p className="lead">
        {bot && (
          <>
            {tr("只统计已开启群功能的群聊。命令不受这些开关影响。")}{" "}
            {tr("群名每 {0} 天更新一次。", refreshDays)}{" "}
          </>
        )}
        {tr("群昵称在控制台内共享。")}
      </p>
      <GroupEditor summary={summary} refresh={refresh} bot={bot} />
      {!assigned.length && <Empty icon={UsersRound} text={tr("还没有配置群组")} />}
      {(["telegram", "discord"] as const).map((platform) => {
        const groups = assigned.filter((g) => g.platform === platform);
        if (!groups.length) return null;
        return (
          <section key={platform} className="mb-6">
            <div className="mb-2 flex items-center justify-between">
              <h2>{platform === "discord" ? "Discord" : "Telegram"}</h2>
              {platform === "telegram" && (
                <Button
                  variant="ghost"
                  className="text-primary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const { updated, failed } = await api<{ updated: number; failed: number }>(
                        "groups/sync",
                        "POST",
                      );
                      await refresh();
                      if (failed) toast.warning(tr("已更新 {0} 个群名，{1} 个未能获取", updated, failed));
                      else toast.success(tr("已更新 {0} 个群名", updated));
                    })
                  }
                >
                  <RefreshCw className={busy ? "animate-spin" : ""} />
                  {tr("更新群名")}
                </Button>
              )}
              {platform === "discord" && (
                <Button
                  variant="ghost"
                  className="text-primary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const { state } = await api<{ state: string }>("discord/connect", "POST");
                      toast(
                        (
                          {
                            connected: tr("已连接 Discord"),
                            connecting: tr("正在连接，请稍后再查"),
                            disabled: tr("请检查 Discord 配置"),
                            webhook: tr("已配置 HTTP 交互模式"),
                          } as Record<string, string>
                        )[state],
                      );
                    })
                  }
                >
                  <Radio />
                  {tr("检查连接")}
                </Button>
              )}
            </div>
            <div className="setting-group">
              {groups.map((g) => (
                <div key={g.id}>
                  <GroupRow group={g} refresh={refresh} bot={bot} />
                  {!bot && <GroupEditor group={g} summary={summary} refresh={refresh} />}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
