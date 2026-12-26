import { toast } from "sonner";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Bell,
  Bot,
  ChevronRight,
  SquareTerminal,
  Database,
  LayoutDashboard,
  LogOut,
  Menu,
  MessagesSquare,
  Moon,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sun,
  UsersRound,
  UserRoundCheck,
  PanelLeft,
} from "lucide-react";
import { useWorkspace } from "@/lib/use-workspace";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Login } from "@/pages/login";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import { IconButton, Loading, Brand } from "@/components/common";
import { Commands } from "@/pages/commands";
import { Overview } from "@/pages/overview";
import { Inbox } from "@/pages/inbox";
import { Devices } from "@/pages/devices";
import { Groups } from "@/pages/groups";
import { Settings } from "@/pages/settings";

const pages = {
  overview: ["工作概览", LayoutDashboard],
  reviews: ["消息审核", ShieldCheck],
  messages: ["群聊记录", MessagesSquare],
  verification: ["入群验证", UserRoundCheck],
  groups: ["群组管理", UsersRound],
  commands: ["命令管理", SquareTerminal],
  devices: ["推送通知", Bell],
  settings: ["系统设置", Settings2],
} as const;
type Page = keyof typeof pages;

export function App() {
  const [dark, setDark] = useState(() =>
    localStorage.theme ? localStorage.theme === "dark" : matchMedia("(prefers-color-scheme:dark)").matches,
  );
  const { summary, loading, error, accessError, route, version, refresh, setup, open, setOpen } = useWorkspace();
  const [collapsed, setCollapsed] = useState(false);
  const [key, id] = route.slice(1).split("/");
  const page: Page = Object.hasOwn(pages, key) ? (key as Page) : "overview";
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  useEffect(() => {
    document.title = (summary ? pages[page][0] : "群聊管理中心") + " · Telegram Bot";
    document.querySelector("main")?.scrollTo(0, 0);
  }, [page, summary?.ready]);
  const toggle = (
    <IconButton
      label={dark ? "浅色模式" : "深色模式"}
      icon={dark ? Sun : Moon}
      onClick={() => {
        localStorage.theme = dark ? "light" : "dark";
        setDark(!dark);
      }}
    />
  );
  if (summary === undefined) return <Loading />;
  if (accessError)
    return (
      <main className="grid min-h-dvh place-items-center p-6">
        <div className="max-w-sm space-y-5">
          <Brand />
          <p role="alert" className="text-sm">{accessError}</p>
          <Button onClick={() => location.reload()}>重新加载</Button>
        </div>
      </main>
    );
  if (!summary) return <Login error={error} theme={toggle} onLogin={() => refresh()} />;
  const sidebar = (
    <div className="flex h-full min-h-0 flex-col bg-sidebar px-4">
      <a
        href="#overview"
        onClick={() => setOpen(false)}
        className="flex h-[74px] shrink-0 items-center px-2"
      >
        <Brand />
      </a>
      <nav className="flex-1 overflow-y-auto pb-6">
        {(Object.keys(pages) as Page[]).map((k) => {
          const [label, Icon] = pages[k];
          return (
            <div key={k}>
              {(k === "overview" || k === "groups") && (
                <div className="mt-7 mb-2 px-3 text-xs font-medium text-muted-foreground">
                  {k === "overview" ? "工作空间" : "管理"}
                </div>
              )}
              <a
                href={"#" + k}
                className={cn("nav-link", page === k && "selected")}
                aria-current={page === k ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                <Icon />
                {label}
                {k === "reviews" && !!summary.stats?.pending && <strong>{summary.stats.pending}</strong>}
              </a>
            </div>
          );
        })}
      </nav>
      <div className="flex items-center gap-2.5 border-t py-5">
        <div className="grid size-9 shrink-0 place-items-center rounded-full bg-foreground text-background">
          <Bot size={19} />
        </div>
        <div className="min-w-0 flex-1">
          <b className="block truncate text-sm" title={summary.accessEmail}>{summary.accessEmail || "管理员"}</b>
          <p className="truncate text-xs text-muted-foreground">{summary.bot}</p>
        </div>
        <IconButton
          label="退出登录"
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
    </div>
  );
  return (
    <div className="flex h-dvh">
      {!collapsed && <aside className="hidden w-56 shrink-0 border-r lg:block xl:w-60">{sidebar}</aside>}
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-15 shrink-0 items-center gap-2 border-b px-4 text-muted-foreground md:px-7">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button aria-label="打开菜单" variant="ghost" size="icon" className="lg:hidden">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[278px]" aria-describedby={undefined}>
              <SheetTitle className="sr-only">后台导航</SheetTitle>
              {sidebar}
            </SheetContent>
          </Sheet>
          <div className="hidden lg:block">
            <IconButton icon={PanelLeft} label="切换侧栏" onClick={() => setCollapsed(!collapsed)} />
          </div>
          <span className="mr-2 hidden h-4 border-r sm:block" />
          <span className="hidden text-sm sm:block">管理中心</span>
          <ChevronRight className="hidden size-3 sm:block" />
          <span className="mr-auto text-sm font-medium text-foreground">{pages[page][0]}</span>
          <IconButton label="刷新" icon={RefreshCw} busy={loading} onClick={() => refresh(true)} />
          {toggle}
          <IconButton icon={Bell} label="推送通知" onClick={() => (location.hash = "devices")} />
        </header>
        <main className="min-h-0 flex-1 overflow-auto">
          {!summary.ready ? (
            <div className="mx-auto max-w-lg px-6 pt-24">
              <Database className="mb-6 size-9 text-primary" />
              <h1>准备工作区</h1>
              <p className="my-5 text-muted-foreground">
                首次使用需要在 D1 创建数据表，已有记录会保留。完成后请到系统设置初始化机器人。
              </p>
              <Button disabled={loading} onClick={setup}>
                准备数据库 <ArrowRight />
              </Button>
            </div>
          ) : page === "overview" ? (
            <Overview summary={summary} version={version} />
          ) : page === "groups" ? (
            <Groups summary={summary} />
          ) : page === "commands" ? (
            <Commands key={version} />
          ) : page === "devices" ? (
            <Devices summary={summary} refresh={refresh} />
          ) : page === "settings" ? (
            <Settings summary={summary} refresh={refresh} />
          ) : (
            <Inbox
              key={route}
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
