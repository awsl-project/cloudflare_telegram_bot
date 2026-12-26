import { navigate, followLink } from "./navigation";
import { tr } from "@/lib/i18n";
import { useEffect, useEffectEvent, useState, useRef } from "react";
import { toast } from "sonner";
import { api, type Summary } from "./api";

export function useWorkspace() {
  const [summary, setSummary] = useState<Summary | null>();
  const [error, setError] = useState("");
  const [accessError, setAccessError] = useState("");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const [route, setRoute] = useState(location.pathname);
  const [page] = route.slice(1).split("/");
  const seq = useRef(0);
  async function refresh(reload = false, afterSave = false) {
    const n = ++seq.current;
    setLoading(true);
    try {
      const s = await api<Summary>("summary");
      if (n !== seq.current) {
        if (afterSave) throw new Error();
        return;
      }
      setSummary(s);
      setAccessError("");
      setError("");
      if (reload) setVersion((v) => v + 1);
    } catch (e) {
      if (afterSave) throw new Error(tr("已保存，但未能刷新数据。请刷新页面确认。"));
      if (n !== seq.current) return;
      const msg = (e as Error).message;
      if (summary) toast.error(msg);
      else {
        setSummary(null);
        setError(msg);
      }
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }
  const reload = useEffectEvent(() => {
    void refresh(true);
  });
  useEffect(() => {
    const signout = (event: Event) => {
      seq.current++;
      setLoading(false);
      setSummary(null);
      setOpen(false);
      setAccessError(event instanceof CustomEvent ? event.detail : "");
      setError("");
    };
    const onRoute = () => {
      setRoute(location.pathname.replace(/\/+$/, "") || "/");
      setOpen(false);
    };
    const message = (e: MessageEvent) => {
      if (!/^\/(devices|reviews\/[a-f0-9-]{36})$/.test(e.data?.path)) return;
      if (location.pathname === e.data.path) reload();
      else navigate(e.data.path);
    };
    window.addEventListener("popstate", onRoute);
    window.addEventListener("navigate", onRoute);
    document.addEventListener("click", followLink);
    window.addEventListener("unauthorized", signout);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register(import.meta.env.DEV ? "/src/sw.ts" : "/sw.js", {
          scope: "/",
          type: import.meta.env.DEV ? "module" : "classic",
        })
        .catch(() => toast.error(tr("推送服务注册失败")));
      navigator.serviceWorker.addEventListener("message", message);
    }
    sessionStorage.removeItem("admin_secret");
    void refresh();
    return () => {
      window.removeEventListener("popstate", onRoute);
      window.removeEventListener("navigate", onRoute);
      document.removeEventListener("click", followLink);
      window.removeEventListener("unauthorized", signout);
      navigator.serviceWorker?.removeEventListener("message", message);
    };
  }, []);
  useEffect(() => {
    if (summary) void refresh();
  }, [page]);
  async function setup() {
    if (!summary || summary.ready || loading) return;
    setLoading(true);
    try {
      await api("setup", "POST");
      if (summary.database === "empty") navigate("/bots");
      await refresh();
    } catch (e) {
      toast.error((e as Error).message);
      setLoading(false);
    }
  }
  return { summary, loading, error, accessError, route, version, refresh, setup, open, setOpen };
}
