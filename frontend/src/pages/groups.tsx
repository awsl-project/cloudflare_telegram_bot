import { tr } from "@/lib/i18n";
import { GroupEditor } from "./configuration";
import { useState } from "react";
import { refreshDays, enabledFeatures } from "../../../shared/admin";
import type { BotProfile } from "../../../shared/admin";
import { ChevronRight, Check, CircleMinus, Hash, Pencil, RefreshCw, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { belongsToDiscord, discordId, groupFeatures, groupName, type Group } from "../../../shared/groups";
import { GroupAvatar } from "@/components/group-avatar";
import { Confirm, Empty, useTask } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { api, type Summary } from "@/lib/api";

function Servers({
  bot,
  revision,
  refresh,
}: {
  bot: string;
  revision: string;
  refresh: () => Promise<void>;
}) {
  const [list, setList] = useState<{ id: string; name: string }[]>();
  const { busy, pending, run } = useTask();
  const url = "discord/servers?bot=" + bot;
  return (
    <>
      <Button
        variant="outline"
        disabled={busy}
        loading={pending === "load"}
        aria-expanded={!!list}
        onClick={() => (list ? setList(undefined) : run(async () => setList(await api(url)), "load"))}
      >
        {list ? tr("收起服务器") : tr("选择服务器")}
      </Button>
      {list && (
        <div className="setting-group mt-3 basis-full">
          {!list.length && <Empty text={tr("此 Bot 尚未加入服务器。")} />}
          {list.map(({ id, name }) => (
            <Confirm
              key={id}
              title={tr("启用「{0}」的全部文字频道？", name)}
              description={tr(
                "开启斜杠命令和 /ask，有历史权限的频道还会同步聊天记录。保留原有手动管理权限。",
              )}
              action={tr("启用")}
              onConfirm={() =>
                run(async () => {
                  const result = await api<{ count: number; history: number }>(url, "PUT", { id, revision });
                  await refresh();
                  toast.success(
                    tr(
                      "已启用 {0} 个频道，其中 {1} 个同步历史。请到命令页同步菜单。",
                      result.count,
                      result.history,
                    ),
                  );
                })
              }
            >
              <button className="bot-row w-full text-left" disabled={busy}>
                <GroupAvatar group={id} size={36} />
                <span className="min-w-0 flex-1">
                  <b className="block truncate">{name}</b>
                  <span className="text-sm text-muted-foreground">{id}</span>
                </span>
                <ChevronRight />
              </button>
            </Confirm>
          ))}
        </div>
      )}
    </>
  );
}

function DiscordActions({ id, bot }: { id: string; bot: string }) {
  const { busy, run } = useTask();
  const [action, setAction] = useState("delete");
  const [value, setValue] = useState("");
  const [guild, channel] = id.split(":");
  const prefix = `https://discord.com/channels/${guild}/${channel}/`;
  const target = action === "delete" && value.startsWith(prefix) ? value.slice(prefix.length) : value;
  const label = action === "delete" ? tr("删除消息") : action === "kick" ? tr("移出成员") : tr("封禁成员");
  const hint = action === "delete" ? tr("本频道消息链接或消息 ID") : tr("成员 ID");
  return (
    <div className="mt-2 grid gap-2 pb-4 sm:grid-cols-[auto_1fr_auto]">
      <Select
        aria-label={tr("手动管理")}
        value={action}
        onChange={(e) => {
          setAction(e.target.value);
          setValue("");
        }}
      >
        <option value="delete">{tr("删除消息")}</option>
        <option value="kick">{tr("移出成员")}</option>
        <option value="ban">{tr("封禁成员")}</option>
      </Select>
      <Input
        aria-label={hint}
        placeholder={hint}
        value={value}
        onChange={(e) => setValue(e.target.value.trim())}
      />
      <Confirm
        danger
        title={label}
        description={
          action === "delete"
            ? tr("确认删除频道 {0} 的消息 {1}？此操作无法撤销。", channel, target)
            : tr("确认对服务器 {0} 的成员 {1} 执行此操作？影响整个服务器。", guild, target)
        }
        action={label}
        onConfirm={() =>
          run(async () => {
            await api("discord/manage?bot=" + bot, "POST", { id, action, target });
            setValue("");
            toast.success(tr("操作成功"));
          })
        }
      >
        <Button variant="outline" disabled={busy || !discordId.test(target)}>
          {label}
        </Button>
      </Confirm>
    </div>
  );
}

function GroupRow({ group, refresh, bot }: { group: Group; refresh: () => Promise<void>; bot?: BotProfile }) {
  const { id, platform, nickname, flags } = group;
  const [editing, setEditing] = useState(false);
  const { busy, run } = useTask();
  const discord = platform === "discord";
  const features = Object.values(groupFeatures[platform]);
  const name = discord ? nickname || group.title || id.split(":")[1] : groupName(group, tr);
  const enabled = bot ? enabledFeatures(bot, group) : [];
  return (
    <div
      className={
        bot
          ? "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-3 has-[form]:grid-cols-1"
          : "grid items-center gap-3 pt-3 sm:grid-cols-[minmax(0,1fr)_1.2fr]"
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
                  await api("groups/nickname", "PUT", {
                    id,
                    platform,
                    nickname: next,
                    bot: group.discordBot,
                  });
                  await refresh();
                  setEditing(false);
                  toast.success(next ? tr("已保存群昵称") : tr("已恢复默认名称"));
                });
              }}
            >
              <Input
                autoFocus
                disabled={busy}
                name="nickname"
                aria-label={tr("群昵称")}
                maxLength={48}
                defaultValue={nickname}
                placeholder={group.title || tr("留空恢复默认名称")}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && !busy) setEditing(false);
                }}
              />
              <Button size="sm" loading={busy}>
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
              className="flex min-h-9 max-w-full items-center gap-2 text-left font-semibold hover:text-primary"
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
            {discord ? "# " + id.split(":")[1] : id}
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
        <div className="grid grid-cols-2 gap-3 text-sm">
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
  discordBot = "",
}: {
  discordBot?: string;
  summary: Summary;
  refresh: () => Promise<void>;
  bot?: BotProfile;
}) {
  const assigned = summary.groups.filter((g) =>
    bot ? g.bots?.includes(bot.id) : belongsToDiscord(g, discordBot),
  );
  const sections = new Map<string, Group[]>();
  for (const group of assigned) {
    const server = bot ? "" : group.id.split(":")[0];
    if (!sections.has(server)) sections.set(server, []);
    sections.get(server)!.push(group);
  }
  const enabled = bot ? assigned.filter((g) => enabledFeatures(bot, g).length).length : assigned.length;
  const { busy, run } = useTask();
  return (
    <div>
      <h1 className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {bot ? tr("群组管理") : tr("频道管理")}
        <span className="page-count">{bot ? tr("已启用 {0} 个群", enabled) : tr("{0} 个频道", enabled)}</span>
      </h1>
      <p className="lead">
        {bot
          ? tr("只统计已开启群功能的群聊。命令不受这些开关影响。") +
            " " +
            tr("群名每 {0} 天更新一次。", refreshDays)
          : tr("每个频道独立设置命令、聊天记录、AI 问答和手动管理。")}{" "}
        {bot && tr("群昵称在控制台内共享。")}
      </p>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-x-2">
        <GroupEditor discordBot={discordBot} summary={summary} refresh={refresh} bot={bot} />
        {!bot && <Servers bot={discordBot} revision={summary.services.revision} refresh={refresh} />}
        {bot && !!assigned.length && (
          <Button
            variant="ghost"
            loading={busy}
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
            {!busy && <RefreshCw />}
            {tr("更新群名")}
          </Button>
        )}
      </div>
      {!assigned.length && (
        <Empty icon={bot ? UsersRound : Hash} text={bot ? tr("还没有配置群组") : tr("还没有配置频道")} />
      )}
      {Array.from(sections, ([server, groups]) => (
        <section key={server}>
          {server && (
            <h2 className="section-label flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="break-all text-base text-foreground">
                {groups[0].serverName || tr("服务器")}
              </span>
              <span className="text-xs font-normal tabular-nums">{server}</span>
              <span className="ml-auto font-normal">{tr("{0} 个频道", groups.length)}</span>
            </h2>
          )}
          <div className="setting-group">
            {groups.map((g) => (
              <div key={g.id}>
                <GroupRow group={g} refresh={refresh} bot={bot} />
                {!bot && (
                  <div className="flex flex-wrap items-start gap-x-3 pb-1.5 sm:pl-8">
                    <GroupEditor discordBot={discordBot} group={g} summary={summary} refresh={refresh} />
                    {g.flags[3] && (
                      <details className="min-w-0 flex-1 open:basis-full">
                        <summary className="flex min-h-9 w-fit cursor-pointer items-center gap-1 px-2 text-sm font-medium text-primary max-sm:min-h-11">
                          {tr("手动管理")}
                        </summary>
                        <DiscordActions bot={discordBot} id={g.id} />
                      </details>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
