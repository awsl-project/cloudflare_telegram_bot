import { discordCommandsEnabled } from "../../shared/groups";
import { DropdownMenu as Menu } from "radix-ui";
import { toast } from "sonner";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Bell,
  Ellipsis,
  SquareTerminal,
  Database,
  LayoutDashboard,
  LogOut,
  Settings as SettingsIcon,
  MessagesSquare,
  Moon,
  RefreshCw,
  Inbox as InboxIcon,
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
  overview: ["工作概览", LayoutDashboard, "bg-cyan-500"],
  reviews: ["消息审核", InboxIcon, "bg-blue-500"],
  messages: ["群聊记录", MessagesSquare, "bg-green-500"],
  verification: ["入群验证", UserRoundCheck, "bg-orange-500"],
  groups: ["群组管理", UsersRound, "bg-indigo-500"],
  commands: ["命令管理", SquareTerminal, "bg-purple-500"],
  devices: ["推送通知", Bell, "bg-red-500"],
  settings: ["系统设置", SettingsIcon, "bg-zinc-500"],
} as const;
type Page = keyof typeof pages;

export function App() {
  const [dark, setDark] = useState(() =>
    localStorage.theme ? localStorage.theme === "dark" : matchMedia("(prefers-color-scheme:dark)").matches,
  );
  const { summary, loading, error, accessError, route, version, refresh, setup, open, setOpen } =
    useWorkspace();
  const [tools, setTools] = useState<HTMLDivElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [key, id] = route.slice(1).split("/");
  const page: Page = Object.hasOwn(pages, key) ? (key as Page) : "overview";
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", dark ? "#19191c" : "#ffffff");
  }, [dark]);
  useEffect(() => {
    document.title = (summary ? pages[page][0] : "群组管理") + " · Bot Console";
    document.querySelector("main")?.scrollTo(0, 0);
  }, [route, summary?.ready]);
  function changeTheme() {
    localStorage.theme = dark ? "light" : "dark";
    setDark(!dark);
  }
  const themeLabel = dark ? "浅色模式" : "深色模式";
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
          <Button onClick={() => location.reload()}>重新加载</Button>
        </div>
      </main>
    );
  if (!summary) return <Login error={error} theme={toggle} onLogin={() => refresh()} />;
  const sidebar = (
    <div className="flex h-full min-h-0 flex-col sidebar">
      <a
        href="#overview"
        onClick={() => setOpen(false)}
        className="flex h-[72px] shrink-0 items-center px-2"
      >
        <Brand />
      </a>
      <nav className="flex-1 overflow-y-auto pb-6">
        {(Object.keys(pages) as Page[]).map((k) => {
          const [label, Icon, color] = pages[k];
          return (
            <div key={k}>
              {k === "groups" && (
                <div className="mt-7 mb-1.5 px-3 text-xs font-semibold text-muted-foreground">管理</div>
              )}
              <a
                href={"#" + k}
                className={cn("nav-link", page === k && "selected")}
                aria-current={page === k ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                <span className={cn("app-icon", color)}>
                  <Icon />
                </span>
                {label}
                {k === "reviews" && !!summary.stats?.pending && <strong>{summary.stats.pending}</strong>}
              </a>
            </div>
          );
        })}
      </nav>
      <div className="flex items-center gap-2.5 px-1 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-linear-to-b from-slate-300 to-slate-500 text-base font-medium text-white">
          {(summary.accessEmail || "管理员")[0].toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <b className="block truncate text-sm" title={summary.accessEmail}>
            {summary.accessEmail || "管理员"}
          </b>
          <p className="truncate text-xs text-muted-foreground">
            {summary.groups.length} 个群组 · {new Set(summary.groups.map((g) => g.platform)).size} 个平台
          </p>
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
  const primary = [
    ["overview", "概览"],
    ["reviews", "审核"],
    ["messages", "记录"],
    ["verification", "验证"],
  ] as const;
  return (
    <div className="flex h-dvh">
      {!collapsed && <aside className="hidden w-[247px] shrink-0 border-r lg:block">{sidebar}</aside>}
      <section className="relative flex min-w-0 flex-1 flex-col">
        <header className="toolbar">
          <div className="hidden lg:block">
            <IconButton icon={PanelLeft} label="切换侧栏" onClick={() => setCollapsed(!collapsed)} />
          </div>
          <span className="mr-auto ml-1 truncate text-sm font-medium">
            {["reviews", "messages", "verification"].includes(page)
              ? pages[page][0]
              : summary.bot || "群聊管理"}
          </span>
          <div ref={setTools} className="flex items-center gap-2 empty:hidden sm:gap-3" />
          <Menu.Root>
            <Menu.Trigger asChild>
              <Button aria-label="更多操作" variant="ghost" size="icon">
                <Ellipsis />
              </Button>
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content align="end" sideOffset={8} className="action-menu">
                <Menu.Item onSelect={() => refresh(true)} disabled={loading}>
                  <RefreshCw />
                  刷新
                </Menu.Item>
                <Menu.Item onSelect={changeTheme}>
                  <ThemeIcon />
                  {themeLabel}
                </Menu.Item>
                <Menu.Item
                  onSelect={() => {
                    location.hash = "devices";
                  }}
                >
                  <Bell />
                  推送通知
                </Menu.Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        </header>
        <Sheet open={open} onOpenChange={setOpen}>
          <nav aria-label="主导航" className="tab-bar lg:hidden">
            {primary.map(([k, label]) => {
              const Icon = pages[k][1];
              return (
                <a key={k} href={"#" + k} aria-current={page === k ? "page" : undefined}>
                  <Icon />
                  {label}
                </a>
              );
            })}
            <SheetTrigger aria-label="打开菜单" data-selected={!primary.some(([k]) => k === page)}>
              <Ellipsis />
              更多
            </SheetTrigger>
          </nav>
          <SheetContent side="left" className="w-[278px]" aria-describedby={undefined}>
            <SheetTitle className="sr-only">后台导航</SheetTitle>
            {sidebar}
          </SheetContent>
        </Sheet>
        <main
          className={cn(
            "workspace min-h-0 flex-1 overflow-auto",
            ["settings", "commands", "devices", "groups"].includes(page) && "preferences",
          )}
        >
          {!summary.ready ? (
            <div className="wrap max-w-2xl pt-16">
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
            <Groups summary={summary} refresh={refresh} />
          ) : page === "commands" ? (
            <Commands key={version} discord={summary.groups.some(discordCommandsEnabled)} />
          ) : page === "devices" ? (
            <Devices summary={summary} refresh={refresh} />
          ) : page === "settings" ? (
            <Settings tools={tools} summary={summary} refresh={refresh} />
          ) : (
            <Inbox
              key={route}
              tools={tools}
              groups={summary.groups}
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
