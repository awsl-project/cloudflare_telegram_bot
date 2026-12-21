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
    <main className="login">
      <div className="poster" aria-hidden="true" />
      <div className="login-inner">
        <div className="flex items-center justify-between">
          <Brand />
          {theme}
        </div>
        <form onSubmit={submit} className="mx-auto w-full max-w-[380px] py-10">
          <div className="eyebrow">
            <span /> ADMIN CONSOLE
          </div>
          <h1 className="mt-4 mb-3 text-[clamp(30px,3vw,40px)] font-bold tracking-tight">群聊管理中心</h1>
          <p className="mb-9 text-[15px] text-muted-foreground">登录以管理群聊、处理审核和接收通知。</p>
          <label htmlFor="secret" className="text-sm font-semibold">
            管理密钥
          </label>
          <div className="relative mt-2">
            <KeyRound className="absolute top-4 left-4 size-4 text-muted-foreground" />
            <Input
              type={show ? "text" : "password"}
              name="secret"
              id="secret"
              className="h-12 px-11"
              placeholder="输入 ADMIN_SECRET"
              autoComplete="current-password"
              required
            />
            <Button
              type="button"
              className="absolute top-1.5 right-1.5 text-muted-foreground"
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
        </form>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <LockKeyhole className="size-3.5" />
          仅限管理员访问<span className="ml-auto font-semibold">Cloudflare Workers</span>
        </div>
      </div>
    </main>
  );
}
