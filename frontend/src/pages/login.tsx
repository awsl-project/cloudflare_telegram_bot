import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, Eye, EyeOff, KeyRound, LoaderCircle, LockKeyhole } from "lucide-react";
import { Brand } from "@/components/common";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

export function Login({
  onLogin,
  error,
  theme,
}: {
  onLogin: () => Promise<void>;
  error: string;
  theme: ReactNode;
}) {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const secret = String(new FormData(e.currentTarget).get("secret")).trim();
    if (!secret) return setProblem("请输入管理密钥");
    setProblem("");
    setBusy(true);
    try {
      await api("login", "POST", undefined, secret);
      await onLogin();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="flex min-h-dvh flex-col">
      <header className="toolbar">
        <div className="mr-auto text-foreground">
          <Brand />
        </div>
        {theme}
      </header>
      <div className="grid flex-1 place-items-center px-6 py-10">
        <form onSubmit={submit} className="w-full max-w-[356px] pb-16">
          <img src="/icon.svg" alt="" className="mx-auto mb-6 size-20" />
          <h1 className="text-center">Bot Console</h1>
          <p className="mt-3 mb-8 text-center text-sm text-muted-foreground">
            登录后可管理各平台的群组、审核消息和配置机器人。
          </p>
          <label htmlFor="secret" className="text-sm font-semibold">
            管理密钥
          </label>
          <div className="relative mt-2">
            <KeyRound className="absolute top-4 left-4 size-4 text-muted-foreground" />
            <Input
              type={show ? "text" : "password"}
              name="secret"
              id="secret"
              className="h-12 rounded-2xl px-11"
              placeholder="输入 ADMIN_SECRET"
              autoComplete="current-password"
              required
            />
            <Button
              type="button"
              className="absolute top-1 right-1 size-10 text-muted-foreground"
              variant="ghost"
              size="icon"
              aria-label={show ? "隐藏密钥" : "显示密钥"}
              onClick={() => setShow(!show)}
            >
              {show ? <EyeOff /> : <Eye />}
            </Button>
          </div>
          {(problem || error) && (
            <div role="alert" className="mt-3 text-sm text-destructive">
              {problem || error}
            </div>
          )}
          <Button disabled={busy} className="mt-6 h-12 w-full text-base">
            {busy ? (
              <LoaderCircle className="animate-spin" />
            ) : (
              <>
                登录后台
                <ArrowRight />
              </>
            )}
          </Button>
          <div className="mt-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <LockKeyhole className="size-3.5" />
            仅限管理员访问
          </div>
        </form>
      </div>
    </main>
  );
}
