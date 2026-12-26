import { tr } from "@/lib/i18n";
import { BotEditor, RemoveGroup } from "./configuration";
import { lazy, Suspense, useState } from "react";
import {
  BookOpen,
  Copy,
  Hash,
  RefreshCw,
  type LucideIcon,
  KeyRound,
  MessageSquareText,
  Plus,
  ChevronLeft,
  ChevronRight,
  Radio,
  ShieldCheck,
  SquareTerminal,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import {
  enabledFeatures,
  textLimits,
  type BotProfile,
  type DiscordPrompt,
  type Summary,
} from "../../../shared/admin";
import {
  belongsToDiscord,
  discordCommandsEnabled,
  groupName,
  groupKey,
  libraryKey,
  libraryTargets,
} from "../../../shared/groups";
import { api } from "@/lib/api";
import { Empty, Loading, useTask } from "@/components/common";
import { GroupAvatar } from "@/components/group-avatar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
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
  const targets = libraryTargets(summary.groups, tr);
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
                      .map((key) => targets.find((target) => target.key === key)?.name || tr("原频道授权"))
                      .join("、") || tr("未分配")}{" "}
                · {lib.repo}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              disabled={busy}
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
          loading={busy}
          disabled={!changes}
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

function ServerPrompt({
  server,
  summary,
  refresh,
}: Pick<Props, "summary" | "refresh"> & {
  server: ReturnType<typeof libraryTargets>[number];
}) {
  const current = summary.discordPrompts?.[server.key];
  const [draft, setDraft] = useState<DiscordPrompt>();
  const { busy, run } = useTask();
  const fallback = tr("中性助手");
  return (
    <Sheet
      open={!!draft}
      onOpenChange={(open) => {
        if (!busy) setDraft(open ? (current ?? { instructions: "", version: "" }) : undefined);
      }}
    >
      <SheetTrigger asChild>
        <button className="bot-row w-full text-left">
          <GroupAvatar group={server.key} size={36} />
          <span className="min-w-0 flex-1">
            <b className="block truncate">{server.name}</b>
            <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
              <span className="break-all">{server.group.id.split(":")[0]}</span>
              <span>{tr("{0} 个频道", server.count)}</span>
            </span>
          </span>
          <span className="text-sm text-muted-foreground">
            {current?.instructions ? tr("自定义") : fallback}
          </span>
          <ChevronRight />
        </button>
      </SheetTrigger>
      {draft && (
        <SheetContent side="editor" showCloseButton={false} aria-describedby={undefined}>
          <SheetTitle className="sheet-title">
            <span className="truncate">{server.name} · /ask</span>
          </SheetTitle>
          <div className="sheet-body pt-0">
            <label className="panel block py-4 text-sm font-medium">
              {tr("答疑提示词")}
              <textarea
                className="editor"
                rows={7}
                maxLength={textLimits.instructions}
                placeholder={fallback}
                value={draft.instructions}
                disabled={busy}
                onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
              />
            </label>
            <p className="footnote">
              {tr("留空使用中性助手。修改后本服务器的各频道会开始新会话，已同步的聊天记录保留。")}
            </p>
          </div>
          <div className="sheet-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setDraft(undefined)}>
              {tr("取消")}
            </Button>
            <Button
              loading={busy}
              disabled={draft.instructions.trim() === (current?.instructions ?? "")}
              onClick={() =>
                run(async () => {
                  await api("discord/prompt?bot=" + server.group.discordBot, "PUT", {
                    guild: server.group.id.split(":")[0],
                    ...draft,
                  });
                  await refresh();
                  setDraft(undefined);
                  toast.success(tr("设置已保存"));
                })
              }
            >
              {tr("保存")}
            </Button>
          </div>
        </SheetContent>
      )}
    </Sheet>
  );
}

export function Bots({ summary, id, section, chat, refresh, tools, version }: Props) {
  const { bots, groups } = summary;
  const { discordBots } = summary.services;
  const discord = discordBots.find((app) => app.key === id);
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
                <b className="block truncate font-semibold">{bot.name}</b>
                <span className="block truncate text-sm text-muted-foreground">
                  Telegram · {bot.username ? "@" + bot.username : "ID " + bot.id}
                </span>
              </span>
              <ChevronRight />
            </a>
          ))}
          {discordBots.map((discord) => (
            <a key={discord.key} className="bot-row" href={"/bots/" + discord.key}>
              <GroupAvatar group={discord.key} size={44} />
              <span className="min-w-0 flex-1">
                <b className="block truncate">{discord.name}</b>
                <span className="block truncate text-sm text-muted-foreground">Discord · {discord.id}</span>
              </span>
              <ChevronRight />
            </a>
          ))}
          {!bots.length && !discordBots.length && <Empty text={tr("暂无已配置的 Bot")} />}
        </div>
        <div className="setting-group mt-5">
          <a className="bot-row text-primary" href="/bots/new">
            <Plus size={18} />
            {tr("添加 Telegram Bot")}
            <ChevronRight />
          </a>
          <a className="bot-row text-primary" href="/bots/new-discord">
            <Plus size={18} />
            {tr("添加 Discord Bot")}
            <ChevronRight />
          </a>
        </div>
      </div>
    );
  const backLink = (
    <a className="mb-3 inline-flex min-h-11 max-w-full items-center text-primary" href={back}>
      <ChevronLeft size={19} />
      <span className="truncate">
        {chat ? tr("群组") : section ? owner?.name || discord?.name || "Discord" : tr("我的 Bot")}
      </span>
    </a>
  );
  if (id === "new" || id === "new-discord" || (section === "info" && (owner || discord)))
    return (
      <div className="wrap manage">
        {backLink}
        <BotEditor
          summary={summary}
          refresh={refresh}
          bot={owner}
          app={discord}
          discord={!!discord || id === "new-discord"}
        />
      </div>
    );
  if (discord) {
    const channels = groups.filter((g) => belongsToDiscord(g, id));
    const servers = libraryTargets(channels, tr);
    const commands = channels.filter(discordCommandsEnabled).length;
    const libraries = summary.settings.libraries.filter((lib) =>
      channels.some(
        (g) => lib.groups === "all" || lib.groups.includes(libraryKey(g)) || lib.groups.includes(groupKey(g)),
      ),
    );
    return (
      <div className="wrap manage">
        {backLink}
        {section === "groups" ? (
          <Groups discordBot={id} summary={summary} refresh={refresh} />
        ) : section === "commands" ? (
          channels.length ? (
            <Suspense fallback={<Loading />}>
              <Commands key={version} id={id} />
            </Suspense>
          ) : (
            <>
              <h1>{tr("命令管理")}</h1>
              <p className="lead">{tr("请先添加至少一个频道。")}</p>
              <Button asChild>
                <a href={"/bots/" + id + "/groups"}>{tr("管理频道")}</a>
              </Button>
            </>
          )
        ) : section === "status" ? (
          <DiscordConnection bot={id} />
        ) : section === "prompts" ? (
          <>
            <h1>{tr("答疑提示词")}</h1>
            <p className="lead">{tr("每个服务器单独设置 /ask 提示词，同一服务器的各频道独立保留上下文。")}</p>
            <div className="setting-group">
              {servers.map((server) => (
                <ServerPrompt key={server.key} server={server} summary={summary} refresh={refresh} />
              ))}
              {!servers.length && <Empty icon={Hash} text={tr("还没有配置频道")} />}
            </div>
          </>
        ) : section === "libraries" ? (
          <>
            <h1>{tr("知识库")}</h1>
            <p className="lead">{tr("知识库按服务器分配，问答上下文按频道隔离。")}</p>
            <div className="setting-group">
              {servers.map(({ key, name, count }) => (
                <div key={key} className="setting-row">
                  <div className="min-w-0">
                    <h3 className="break-words">{name}</h3>
                    <p className="break-words">
                      {libraries
                        .flatMap((lib) => {
                          if (lib.groups === "all" || lib.groups.includes(key)) return [lib.name];
                          return lib.groups.some((id) => id.startsWith(key + ":"))
                            ? [lib.name + " · " + tr("原频道授权")]
                            : [];
                        })
                        .join(", ") || tr("未分配")}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm text-muted-foreground">{tr("{0} 个频道", count)}</span>
                </div>
              ))}
              {!channels.length && <Empty icon={Hash} text={tr("还没有配置频道")} />}
            </div>
            <Button asChild variant="ghost" className="mt-4">
              <a href="/libraries">{tr("管理共享知识库")}</a>
            </Button>
          </>
        ) : (
          <BotHome
            id={id}
            name={discord.name}
            subtitle={"Discord · ID " + discord.id}
            entries={[
              [
                tr("管理"),
                [
                  ["info", tr("基本信息"), KeyRound, "bg-sky-500", tr("名称与 Token")],
                  [
                    "groups",
                    tr("频道管理"),
                    Hash,
                    "bg-blue-500",
                    tr("{0} 个服务器 · {1} 个频道", servers.length, channels.length),
                  ],
                  ["commands", tr("命令"), SquareTerminal, "bg-purple-500", tr("{0} 个频道已启用", commands)],
                ],
              ],
              [
                tr("AI 问答 /ask"),
                [
                  ["prompts", tr("答疑提示词"), MessageSquareText, "bg-teal-500", ""],
                  ["libraries", tr("知识库"), BookOpen, "bg-orange-500", libraries.length + tr(" 个库")],
                ],
              ],
              [tr("运行"), [["status", tr("连接状态"), Radio, "bg-indigo-500", "Interactions"]]],
            ]}
          />
        )}
      </div>
    );
  }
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
        <Suspense fallback={<Loading />}>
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
        <BotHome
          id={id}
          name={owner.name}
          subtitle={"Telegram · " + (owner.username ? "@" + owner.username : "ID " + id)}
          entries={entries}
        />
      )}
    </div>
  );
}

type BotMenuItem = readonly [path: string, label: string, icon: LucideIcon, color: string, note: string];
type BotMenu = readonly [title: string, items: readonly BotMenuItem[]];

function BotHome({
  id,
  name,
  subtitle,
  entries,
}: {
  id: string;
  name: string;
  subtitle: string;
  entries: readonly BotMenu[];
}) {
  return (
    <>
      <div className="flex items-center gap-4 px-1 py-2">
        <GroupAvatar group={id} size={68} />
        <div className="min-w-0">
          <h1 className="truncate">{name}</h1>
          <p className="mt-1 truncate text-sm text-muted-foreground">{subtitle}</p>
        </div>
      </div>
      {entries.map(([title, rows]) => (
        <section key={title}>
          <h2 className="section-label">{title}</h2>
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
  );
}

function DiscordConnection({ bot }: { bot: string }) {
  const { busy, run } = useTask();
  const [state, setState] = useState<"connected" | "endpoint" | "disabled">();
  const url = location.origin + "/webhook/discord";
  const results = {
    connected: tr("Discord 回调地址与公钥匹配"),
    endpoint: tr("请在 Discord 开发者后台设置此站点的 Interactions Endpoint URL。"),
    disabled: tr("请在基本信息中重新保存 Discord Bot，更新公钥。"),
  };
  return (
    <>
      <h1 className="mb-6">{tr("连接状态")}</h1>
      <section className="setting-group">
        <div className="setting-row">
          <div className="min-w-0">
            <h3>Interactions Endpoint URL</h3>
            <code className="mt-1 block select-all break-all text-sm text-muted-foreground">{url}</code>
          </div>
          <Button
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                toast.success(tr("回调地址已复制"));
              } catch {
                toast.error(tr("请手动复制回调地址"));
              }
            }}
          >
            <Copy />
            {tr("复制地址")}
          </Button>
        </div>
        <div className="setting-row">
          <div>
            <h3>Discord Interactions</h3>
            <p role="status">{state ? results[state] : tr("检查 Discord 回调地址和应用公钥是否匹配。")}</p>
          </div>
          <Button
            loading={busy}
            onClick={() =>
              run(async () => {
                setState(undefined);
                const result = await api<{ state: keyof typeof results }>(
                  "discord/connect?bot=" + bot,
                  "POST",
                );
                setState(result.state);
              })
            }
          >
            {!busy && <RefreshCw />}
            {busy ? tr("检查中…") : tr("检查连接")}
          </Button>
        </div>
      </section>
    </>
  );
}
