const worker = self as unknown as ServiceWorkerGlobalScope;
worker.addEventListener("install", (e) => e.waitUntil(worker.skipWaiting()));
worker.addEventListener("activate", (e) => e.waitUntil(worker.clients.claim()));
worker.addEventListener("push", (e) => {
    const { review, title, body } = e.data?.json() ?? {};
    const id = typeof review === "string" && /^[a-f\d-]{36}$/.test(review) ? review : "";
    e.waitUntil(
        worker.registration.showNotification(id ? title || "有一条消息待审核" : "测试通知", {
            body: id ? body || "打开管理后台查看详情。" : "此设备已成功接收 Web Push。",
            icon: "/icon-192.png",
            tag: id || "test",
            data: id,
        }),
    );
});
worker.addEventListener("notificationclick", (e) => {
    e.notification.close();
    const target = new URL(
        e.notification.data ? "/#reviews/" + e.notification.data : "/#devices",
        worker.location.origin,
    );
    e.waitUntil(
        (async () => {
            const windows = await worker.clients.matchAll({ type: "window", includeUncontrolled: true });
            const win = windows.find((w) => new URL(w.url).pathname === "/");
            if (win) {
                await win.focus();
                win.postMessage({ hash: target.hash });
                return;
            }
            await worker.clients.openWindow(target.href);
        })(),
    );
});
