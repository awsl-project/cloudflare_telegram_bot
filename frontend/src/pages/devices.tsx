import { useEffect, useState } from "react";
import { BellRing, MonitorSmartphone, Send } from "lucide-react";
import { toast } from "sonner";
import { api, date, type Summary } from "@/lib/api";
import { currentDevice, supported, subscribe, unsubscribe } from "@/lib/push";
import { Button } from "@/components/ui/button";
import { Confirm, Empty, useTask } from "@/components/common";

type Props = { summary: Summary; refresh: () => Promise<void> };
export function Devices({ summary: s, refresh }: Props) {
  const { run, busy } = useTask();
  const [device, setDevice] = useState<string | null>();
  useEffect(() => {
    let active = true;
    async function check() {
      const id = await currentDevice().catch(() => null);
      if (active) setDevice(id);
    }
    void check();
    window.addEventListener("focus", check);
    return () => {
      active = false;
      window.removeEventListener("focus", check);
    };
  }, [s.devices]);
  const enabled = s.devices.find((d) => d.id === device);
  const hint = !s.pushKey
    ? "请先配置 VAPID_KEYS 和 VAPID_SUBJECT。"
    : !supported
      ? "当前浏览器不支持 Web Push。iPhone 请先添加到主屏幕。"
      : Notification.permission === "denied"
        ? "请先在浏览器设置中允许通知。"
        : "";
  return (
    <div className="wrap manage">
      <h1>推送通知</h1>
      <p className="lead">收到待审核消息时通知你，锁屏提醒将隐藏群名和消息原文。</p>
      <section className="setting-group setting-row">
        <div>
          <h2 className="flex items-center gap-2">
            <BellRing className="text-rose-500" size={18} />
            本机通知
          </h2>
          <p>
            {enabled
              ? "本机已订阅待审核消息提醒。"
              : hint ||
                (device
                  ? "浏览器已授权，请重新订阅以恢复提醒。"
                  : "iPhone 请先将此页面添加到主屏幕，再从主屏幕打开。")}
          </p>
        </div>
        {device === undefined ? (
          <span className="text-sm text-muted-foreground" role="status">
            检查中…
          </span>
        ) : enabled ? (
          <span className="text-sm font-medium text-green-700 dark:text-green-400" role="status">
            已开启
          </span>
        ) : (
          <Button
            disabled={!!hint || busy}
            onClick={() =>
              run(async () => {
                await subscribe(s.pushKey!);
                await refresh();
                toast.success("已开启通知，可发送测试");
              })
            }
          >
            {device ? "重新订阅" : "开启通知"}
          </Button>
        )}
      </section>
      {enabled && s.bots.length > 0 && (
        <>
          <h2 className="mt-7 mb-2">本机接收提醒的 Bot</h2>
          <section className="setting-group">
            {s.bots.map((bot) => (
              <label key={bot.id} className="flex min-h-14 items-center justify-between gap-2">
                <span className="truncate">{bot.name}</span>
                <input
                  className="switch"
                  type="checkbox"
                  role="switch"
                  disabled={busy}
                  checked={!enabled.muted[bot.id]}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    void run(async () => {
                      await api("devices/" + enabled.id + "/bots/" + bot.id, "PUT", { enabled: checked });
                      await refresh();
                    });
                  }}
                />
              </label>
            ))}
          </section>
        </>
      )}
      <h2 className="mt-9 mb-3">
        已订阅设备 <span className="ml-1 text-muted-foreground">{s.devices.length}</span>
      </h2>
      <div className="setting-group">
        {s.devices.map((d) => (
          <div key={d.id} className="setting-row">
            <div className="flex items-center gap-4">
              <MonitorSmartphone className="shrink-0 text-primary" />
              <div>
                <h3 className="break-all">
                  {d.device}
                  {device === d.id && <span className="ml-2 text-xs text-primary">本机</span>}
                </h3>
                <p>{date(d.created)} 订阅</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy}
                variant="outline"
                onClick={() =>
                  run(async () => {
                    await api("devices/" + d.id + "/test", "POST");
                    toast.success("测试通知已发送");
                  })
                }
              >
                <Send />
                发送测试
              </Button>
              <Confirm
                title="取消订阅？"
                description="这台设备将停止接收审核提醒。"
                action="取消订阅"
                danger
                onConfirm={() =>
                  run(async () => {
                    await unsubscribe(d.id);
                    await refresh();
                    toast.success("已取消订阅");
                  })
                }
              >
                <Button disabled={busy} variant="ghost" className="text-destructive hover:text-destructive">
                  取消订阅
                </Button>
              </Confirm>
            </div>
          </div>
        ))}
      </div>
      {!s.devices.length && <Empty text="还没有订阅设备" icon={MonitorSmartphone} />}
    </div>
  );
}
