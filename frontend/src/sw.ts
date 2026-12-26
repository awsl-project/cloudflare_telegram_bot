const worker = self as unknown as ServiceWorkerGlobalScope;
worker.addEventListener("install", (e) => e.waitUntil(worker.skipWaiting()));
worker.addEventListener("activate", (e) => e.waitUntil(worker.clients.claim()));
worker.addEventListener("push", (e) => {
    const zh = worker.navigator.language.startsWith("zh");
    const { review, title, body } = e.data?.json() ?? {};
    const id = typeof review === "string" && /^[a-f\d-]{36}$/.test(review) ? review : "";
    e.waitUntil(
        worker.registration.showNotification(id ? title || (zh ? "有一条消息待审核" : "Review pending") : zh ? "测试通知":"Test notification", {
            body: id ? body || (zh ? "打开管理后台查看详情。" : "Open the console for details.") : zh ? "此设备已成功接收 Web Push。" : "Web Push is working on this device.",
            icon: "/icon-192.png",
            tag: id || "test",
            data: id,
        }),
    );
});
worker.addEventListener("notificationclick", (e) => {
    e.notification.close();
    const target = new URL(
        e.notification.data ? "/reviews/" + e.notification.data : "/devices",
        worker.location.origin,
    );
    e.waitUntil(
        (async () => {
            const windows = await worker.clients.matchAll({ type: "window", includeUncontrolled: true });
            const win = windows.find((w) => new URL(w.url).origin === target.origin);
            if (win) {
                await win.focus();
                win.postMessage({ path: target.pathname });
                return;
            }
            await worker.clients.openWindow(target.href);
        })(),
    );
});
