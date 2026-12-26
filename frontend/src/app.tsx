import { Language } from "@/components/language";
import { version as appVersion } from "../../package.json";
import { tr, useLanguage } from "@/lib/i18n";
import { Service } from "@/pages/configuration";
import { GroupAvatar } from "@/components/group-avatar";
import { toast } from "sonner";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  Menu,
  BookOpen,
  Bot,
  Database,
  History,
  LayoutDashboard,
  LogOut,
  Settings as SettingsIcon,
  MessagesSquare,
  Moon,
  RefreshCw,
  Inbox as InboxIcon,
  Sun,
  UserRoundCheck,
  UserRound,
  PanelLeft,
} from "lucide-react";
import { useWorkspace } from "@/lib/use-workspace";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Login } from "@/pages/login";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import { IconButton, Loading, Brand } from "@/components/common";
import { Bots } from "@/pages/bots";
import { Overview } from "@/pages/overview";
import { Audit } from "@/pages/audit";
import { Inbox } from "@/pages/inbox";
import { Devices } from "@/pages/devices";
import { Settings } from "@/pages/settings";

export function App() {
  const language = useLanguage();
  const pages = {
    overview: [tr("工作概览"), LayoutDashboard, "bg-cyan-500"],
    reviews: [tr("消息审核"), InboxIcon, "bg-blue-500"],
    messages: [tr("群聊记录"), MessagesSquare, "bg-green-500"],
    verification: [tr("入群验证"), UserRoundCheck, "bg-orange-500"],
    audit: [tr("审计日志"), History, "bg-teal-600"],
    bots: [tr("我的 Bot"), Bot, "bg-indigo-500"],
    libraries: [tr("共享知识库"), BookOpen, "bg-orange-500"],
    devices: [tr("推送通知"), Bell, "bg-red-500"],
    settings: [tr("系统设置"), SettingsIcon, "bg-zinc-500"],
  } as const;
  type Page = keyof typeof pages;

  const [dark, setDark] = useState(() =>
    localStorage.theme ? localStorage.theme === "dark" : matchMedia("(prefers-color-scheme:dark)").matches,
  );
  const { summary, loading, error, accessError, route, version, refresh, setup, open, setOpen } =
    useWorkspace();
  const [tools, setTools] = useState<HTMLDivElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [key, id, section, chat] = route.slice(1).split("/");
  const page: Page = Object.hasOwn(pages, key) ? (key as Page) : "overview";
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#19191c" : "#ffffff");
  }, [dark]);
  useEffect(() => {
    document.title = (summary ? pages[page][0] : tr("群组管理")) + " · Bot Console";
    document.querySelector("main")?.scrollTo(0, 0);
  }, [route, summary?.ready, language]);
  function changeTheme() {
    localStorage.theme = dark ? "light" : "dark";
    setDark(!dark);
  }
  const themeLabel = dark ? tr("浅色模式") : tr("深色模式");
  const ThemeIcon = dark ? Sun : Moon;
  const toggle = <IconButton label={themeLabel} icon={ThemeIcon} onClick={changeTheme} />;
  if (summary === undefined) return <Loading />;
  if (accessError)
    return (
      <main className="grid min-h-dvh place-items-center p-6">
        <div className="max-w-sm space-y-5">
          <Brand />
          <p role="alert" className="text-sm">
            {accessError}
          </p>
          <Button onClick={() => location.reload()}>{tr("重新加载")}</Button>
        </div>
      </main>
    );
  if (!summary) return <Login error={error} theme={toggle} onLogin={() => refresh()} />;
  const sidebar = (
    <div className="flex h-full min-h-0 flex-col sidebar">
      <a href="/overview" onClick={() => setOpen(false)} className="flex h-[72px] w-fit shrink-0 items-center px-2">
        <Brand className="max-lg:gap-2 max-lg:[&>img]:size-8" />
      </a>
      <nav className="flex-1 overflow-y-auto pb-6">
        {(Object.keys(pages) as Page[]).map((k) => {
          const [label, Icon, color] = pages[k];
          return (
            <div key={k}>
              {k === "bots" && (
                <div className="mt-7 mb-1.5 px-3 text-xs font-semibold text-muted-foreground">
                  {tr("机器人")}
                </div>
              )}
              {k === "libraries" && (
                <div className="mt-7 mb-1.5 px-3 text-xs font-semibold text-muted-foreground">
                  {tr("控制台")}
                </div>
              )}
              <a
                href={"/" + k}
                className={cn("nav-link", page === k && !(k === "bots" && id) && "selected")}
                aria-current={page === k && !(k === "bots" && id) ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                <span className={cn("app-icon", color)}>
                  <Icon />
                </span>
                {label}
                {k === "reviews" && !!summary.stats?.pending && <strong>{summary.stats.pending}</strong>}
              </a>
              {k === "bots" &&
                summary.ready &&
                [
                  ...summary.bots,
                  ...(summary.services.discord
                    ? [{ id: "discord", name: summary.services.discord.name, username: "" }]
                    : []),
                ].map((bot) => (
                  <a
                    key={bot.id}
                    href={"/bots/" + bot.id}
                    className={cn("nav-link my-1 h-14", page === "bots" && id === bot.id && "selected")}
                    aria-current={page === "bots" && id === bot.id ? "page" : undefined}
                    onClick={() => setOpen(false)}
                  >
                    <GroupAvatar group={bot.id} size={32} />
                    <span className="min-w-0">
                      <span className="block truncate">{bot.name}</span>
                      <span className="block truncate text-xs font-normal text-muted-foreground">
                        {bot.id === "discord"
                          ? "Discord"
                          : bot.username
                            ? "@" + bot.username
                            : "Telegram · " + bot.id}
                      </span>
                    </span>
                  </a>
                ))}
            </div>
          );
        })}
      </nav>
      <footer className="shrink-0 border-t px-1 pt-4 pb-1">
        <div className="flex items-center gap-2.5 px-1">
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-b from-slate-400 to-slate-500 text-base font-semibold text-white"
          >
            {summary.accessEmail?.[0]?.toUpperCase() || <UserRound size={19} />}
          </span>
          <div className="min-w-0 flex-1">
            <b className="block truncate text-[13px]" title={summary.accessEmail}>
              {summary.accessEmail || tr("管理员")}
            </b>
            <p className="truncate text-xs text-muted-foreground">
              {summary.accessEmail ? "Cloudflare Access" : tr("管理密钥")}
            </p>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-1">
          <Language compact />
          {toggle}
          <IconButton
            label={tr("退出登录")}
            icon={LogOut}
            onClick={async () => {
              if (summary.accessEmail) return location.replace("/cdn-cgi/access/logout");
              try {
                await api("logout", "POST");
                location.replace("/");
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          />
        </div>
        <div className="flex items-center justify-between px-2 text-xs text-muted-foreground">
          <a
            href="https://github.com/awsl-project/cloudflare-bot-console"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center gap-1 font-medium hover:text-primary max-sm:min-h-11"
          >
            GitHub <ArrowUpRight aria-hidden size={14} />
          </a>
          <span className="tabular-nums">v{appVersion}</span>
        </div>
      </footer>
    </div>
  );
  const primary = [
    ["overview", tr("概览")],
    ["reviews", tr("审核")],
    ["messages", tr("记录")],
    ["verification", tr("验证")],
  ] as const;
  return (
    <div className="flex h-dvh">
      {!collapsed && <aside className="hidden w-[252px] shrink-0 lg:block">{sidebar}</aside>}
      <section className="relative flex min-w-0 flex-1 flex-col">
        <header className="toolbar">
          <div className="hidden lg:block">
            <IconButton icon={PanelLeft} label={tr("切换侧栏")} onClick={() => setCollapsed(!collapsed)} />
          </div>
          <div className="@container flex min-w-0 flex-1 items-center">
            <a
              href="/overview"
              aria-label="Bot Console"
              className={cn("inline-flex min-h-11 min-w-11 items-center", !collapsed && "lg:hidden")}
            >
              <Brand className="gap-2 [&>img]:size-7 @max-[140px]:[&>span]:hidden" />
            </a>
            {!collapsed && ["reviews", "messages", "verification"].includes(page) && (
              <span className="hidden truncate text-sm font-semibold lg:block">{pages[page][0]}</span>
            )}
          </div>
          <div ref={setTools} className="flex items-center gap-1 empty:hidden sm:gap-2" />
          <IconButton label={tr("刷新")} icon={RefreshCw} busy={loading} onClick={() => refresh(true)} />
        </header>
        <Sheet open={open} onOpenChange={setOpen}>
          <nav aria-label={tr("主导航")} className="tab-bar lg:hidden">
            {primary.map(([k, label]) => {
              const Icon = pages[k][1];
              return (
                <a key={k} href={"/" + k} aria-current={page === k ? "page" : undefined}>
                  <Icon />
                  {label}
                </a>
              );
            })}
            <SheetTrigger aria-label={tr("打开菜单")} data-selected={!primary.some(([k]) => k === page)}>
              <Menu />
              {tr("更多")}
            </SheetTrigger>
          </nav>
          <SheetContent
            side="left"
            className="w-[278px]"
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              const active = (event.currentTarget as HTMLElement).querySelector<HTMLElement>(
                'nav [aria-current="page"]',
              );
              if (!active) return;
              event.preventDefault();
              active.focus();
            }}
          >
            <SheetTitle className="sr-only">{tr("后台导航")}</SheetTitle>
            {sidebar}
          </SheetContent>
        </Sheet>
        <main
          className={cn(
            "workspace min-h-0 flex-1 overflow-auto",
            ["settings", "bots", "devices", "libraries"].includes(page) && "preferences",
          )}
        >
          {!summary.ready ? (
            <div className="wrap max-w-xl pt-[12vh] text-center">
              <Database className="mx-auto mb-6 size-12 text-primary" />
              <h1>{tr("准备工作区")}</h1>
              <p className="my-5 text-muted-foreground">
                {tr("首次使用需要在 D1 创建数据表，已有记录会保留。完成后请到「我的 Bot」添加机器人。")}
              </p>
              <Button disabled={loading} onClick={setup}>
                {tr("准备数据库")} <ArrowRight />
              </Button>
            </div>
          ) : page === "overview" ? (
            <Overview summary={summary} version={version} />
          ) : page === "audit" ? (
            <Audit summary={summary} version={version} />
          ) : page === "bots" ? (
            <Bots
              key={route}
              summary={summary}
              tools={tools}
              id={id}
              section={section}
              chat={chat}
              version={version}
              refresh={refresh}
            />
          ) : page === "devices" ? (
            <Devices summary={summary} refresh={refresh} />
          ) : page === "settings" && id ? (
            <Service key={id} section={id} summary={summary} refresh={refresh} />
          ) : page === "settings" || page === "libraries" ? (
            <Settings
              key={page}
              libraries={page === "libraries"}
              tools={tools}
              summary={summary}
              refresh={refresh}
            />
          ) : (
            <Inbox
              key={route}
              tools={tools}
              groups={summary.groups}
              bots={summary.bots}
              kind={page}
              title={pages[page][0]}
              initial={page === "reviews" && id === "deleted" ? "deleted" : undefined}
              version={version}
              id={page === "reviews" && /^[a-f\d-]{36}$/.test(id) ? id : undefined}
              refresh={() => refresh(true)}
            />
          )}
        </main>
      </section>
    </div>
  );
}
