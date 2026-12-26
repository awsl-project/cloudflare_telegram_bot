import { tr } from "@/lib/i18n";
import { BotEditor, RemoveGroup } from "./configuration";
import { lazy, Suspense, useState } from "react";
import {
  BookOpen,
  KeyRound,
  Plus,
  ChevronLeft,
  ChevronRight,
  Radio,
  ShieldCheck,
  SquareTerminal,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { enabledFeatures, type BotProfile, type Summary } from "../../../shared/admin";
import { discordCommandsEnabled, groupName, groupKey } from "../../../shared/groups";
import { api } from "@/lib/api";
import { Empty, useTask } from "@/components/common";
import { GroupAvatar } from "@/components/group-avatar";
import { Button } from "@/components/ui/button";
import { Groups } from "./groups";
import { Connection, Settings } from "./settings";

const Commands = lazy(async () => ({ default: (await import("./commands")).Commands }));

type Props = {
  summary: Summary;
  id?: string;
  section?: string;
  chat?: string;
  version: number;
  tools: HTMLDivElement | null;
  refresh: () => Promise<void>;
};

function Grants({ bot, summary, refresh }: Pick<Props, "summary" | "refresh"> & { bot: BotProfile }) {
  const { busy, run } = useTask();
  const libs = summary.settings.libraries;
  const [changes, setChanges] = useState<string[]>();
  const selected = changes ?? bot.libraries;
  return (
    <>
      <h1>{tr("知识库")}</h1>
      <p className="lead">
        {tr("勾选允许")} {bot.name} {tr("使用的知识库。每个库仍受共享知识库中的群组范围限制。")}
      </p>
      <div className="setting-group">
        {libs.map((lib) => (
          <label className="flex min-h-16 cursor-pointer items-center gap-3 py-3" key={lib.id}>
            <BookOpen size={20} className="shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <b className="block truncate">{lib.name}</b>
              <span className="block truncate text-sm text-muted-foreground">
                {lib.groups === "all"
                  ? tr("全部群组")
                  : lib.groups
                      .map((k) => summary.groups.find((g) => groupKey(g) === k))
                      .map((g) => (g ? groupName(g, tr) : tr("未配置群组")))
                      .join("、")}{" "}
                · {lib.repo}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={selected.includes(lib.id!)}
              onChange={(e) =>
                setChanges(e.target.checked ? [...selected, lib.id!] : selected.filter((v) => v !== lib.id))
              }
            />
          </label>
        ))}
        {!libs.length && <Empty text={tr("暂无共享知识库")} />}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" asChild>
          <a href="/libraries">{tr("管理共享知识库")}</a>
        </Button>
        <Button
          disabled={busy || !changes}
          onClick={() =>
            run(async () => {
              await api("bots/" + bot.id, "PUT", {
                version: bot.version,
                libraries: selected.filter((key) => libs.some((l) => l.id === key)),
              });
              await refresh();
              setChanges(undefined);
              toast.success(tr("已更新知识库授权"));
            })
          }
        >
          {tr("保存授权")}
        </Button>
      </div>
    </>
  );
}

export function Bots({ summary, id, section, chat, refresh, tools, version }: Props) {
  const { bots, groups } = summary;
  const discord = summary.services.discord;
  const owner = bots.find((b) => b.id === id);
  const group = groups.find((g) => g.bots?.includes(id || "") && g.id === chat);
  const back = chat ? "/bots/" + id + "/groups" : section ? "/bots/" + id : "/bots";
  if (!id)
    return (
      <div className="wrap manage">
        <h1>{tr("我的 Bot")}</h1>
        <p className="lead">{tr("选择机器人，管理群组、命令和默认规则。")}</p>
        <div className="setting-group">
          {bots.map((bot) => (
            <a key={bot.id} className="bot-row" href={"/bots/" + bot.id}>
              <GroupAvatar group={bot.id} size={44} />
              <span className="min-w-0 flex-1">
                <b className="block truncate">{bot.name}</b>
                <span className="block truncate text-sm text-muted-foreground">
                  Telegram · {bot.username ? "@" + bot.username : "ID " + bot.id}
                </span>
              </span>
              <ChevronRight />
            </a>
          ))}
          {discord && (
            <a className="bot-row" href="/bots/discord">
              <UsersRound />
              <span className="min-w-0 flex-1">
                <b className="block truncate">{discord.name}</b>
                <span className="block truncate text-sm text-muted-foreground">Discord · {discord.id}</span>
              </span>
              <ChevronRight />
            </a>
          )}
          {!bots.length && !discord && <Empty text={tr("暂无已配置的 Bot")} />}
        </div>
        <div className="setting-group mt-5">
          <a className="bot-row text-primary" href="/bots/new">
            <Plus size={18} />
            {tr("添加 Telegram Bot")}
            <ChevronRight />
          </a>
          {!discord && (
            <a className="bot-row text-primary" href="/bots/new-discord">
              <Plus size={18} />
              {tr("添加 Discord Bot")}
              <ChevronRight />
            </a>
          )}
        </div>
      </div>
    );
  const backLink = (
    <a className="mb-3 inline-flex min-h-11 max-w-full items-center text-primary" href={back}>
      <ChevronLeft size={19} />
      <span className="truncate">
        {chat ? tr("群组") : section ? owner?.name || "Discord" : tr("我的 Bot")}
      </span>
    </a>
  );
  if (
    id === "new" ||
    (id === "new-discord" && !discord) ||
    (section === "info" && (owner || (id === "discord" && discord)))
  )
    return (
      <div className="wrap manage">
        {backLink}
        <BotEditor
          summary={summary}
          refresh={refresh}
          bot={owner}
          discord={id === "discord" || id === "new-discord"}
        />
      </div>
    );
  if (id === "discord" && discord)
    return (
      <div className="wrap manage">
        {backLink}
        {section === "commands" && groups.some(discordCommandsEnabled) ? (
          <Suspense fallback={<Empty text={tr("加载命令中…")} />}>
            <Commands id="discord" />
          </Suspense>
        ) : (
          <>
            <a className="mb-4 block text-primary" href="/bots/discord/info">
              {discord.name} {tr("· 基本信息")}
            </a>
            <p className="mb-4 text-sm text-muted-foreground">
              Interactions Endpoint URL
              <code className="mt-1 block select-all break-all">{location.origin}/webhook/discord</code>
            </p>
            {groups.some(discordCommandsEnabled) && (
              <a className="mb-4 block text-primary" href="/bots/discord/commands">
                {tr("管理 Discord 命令")}
              </a>
            )}
            <Groups summary={summary} refresh={refresh} />
          </>
        )}
      </div>
    );
  if (!owner || (chat && !group))
    return (
      <div className="wrap">
        {backLink}
        <Empty text={tr("找不到此 Bot 或群组")} />
      </div>
    );
  const entries = [
    [
      tr("管理"),
      [
        ["info", tr("基本信息"), KeyRound, "bg-sky-500", tr("名称与 Token")],
        [
          "groups",
          tr("群组"),
          UsersRound,
          "bg-blue-500",
          tr("已启用 {0} 个群", groups.filter((g) => enabledFeatures(owner, g).length).length),
        ],
        ["commands", tr("命令"), SquareTerminal, "bg-purple-500", ""],
      ],
    ],
    [
      tr("默认配置"),
      [
        ["rules", tr("默认规则"), ShieldCheck, "bg-green-600", tr("审核、验证与答疑")],
        [
          "libraries",
          tr("知识库"),
          BookOpen,
          "bg-orange-500",
          summary.settings.libraries.filter((lib) => owner.libraries.includes(lib.id!)).length + tr(" 个库"),
        ],
      ],
    ],
    [tr("运行"), [["status", tr("连接状态"), Radio, "bg-indigo-500", "Webhook"]]],
  ] as const;
  return (
    <div className="wrap manage">
      {backLink}
      {section === "commands" ? (
        <Suspense fallback={<Empty text={tr("加载命令中…")} />}>
          <Commands key={version} id={owner.id} />
        </Suspense>
      ) : section === "libraries" ? (
        <Grants bot={owner} summary={summary} refresh={refresh} />
      ) : section === "status" ? (
        <Connection bot={owner} refresh={refresh} />
      ) : section === "groups" && !group ? (
        <Groups summary={summary} bot={owner} refresh={refresh} />
      ) : section === "rules" || group ? (
        <>
          <h1 className="[overflow-wrap:anywhere]">{group ? groupName(group, tr) : tr("默认规则")}</h1>
          {group && (
            <p className="mt-2 [overflow-wrap:anywhere] text-sm text-muted-foreground">
              {owner.name} {tr("· 群 ID")} {group.id}
            </p>
          )}
          <Settings summary={summary} bot={owner} group={group?.id} tools={tools} refresh={refresh} />
          {group && <RemoveGroup summary={summary} refresh={refresh} bot={owner} group={group} />}
        </>
      ) : (
        <>
          <div className="flex items-center gap-4">
            <GroupAvatar group={id} size={68} />
            <div className="min-w-0">
              <h1 className="truncate">{owner.name}</h1>
              <p className="mt-1 truncate text-sm text-muted-foreground">
                Telegram · {owner.username ? "@" + owner.username : "ID " + id}
              </p>
            </div>
          </div>
          {entries.map(([title, rows]) => (
            <section key={title}>
              <h2 className="mt-7 mb-2 px-3 text-sm text-muted-foreground">{title}</h2>
              <div className="setting-group">
                {rows.map(([path, label, Icon, color, note]) => (
                  <a key={path} className="bot-row" href={"/bots/" + id + "/" + path}>
                    <span className={"app-icon size-[30px] rounded-lg " + color}>
                      <Icon />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                      {label}
                      {note && <span className="text-sm text-muted-foreground">{note}</span>}
                    </span>
                    <ChevronRight />
                  </a>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
