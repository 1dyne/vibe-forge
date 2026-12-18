// 달그락 대장간의 서비스 워커. 하는 일은 알림 하나뿐이다: 푸시를 받아 띄우고, 누르면 그 대화로 간다.
// 화면을 가로채거나 저장해 두지 않는다(fetch 를 듣지 않는다).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = typeof data.title === "string" ? data.title : "달그락 대장간";
  const url = typeof data.url === "string" && data.url.startsWith("/") && !data.url.startsWith("//") ? data.url : "/";
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === "string" ? data.body : "달그락이 기다리고 있어요.",
    icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", lang: "ko",
    tag: typeof data.tag === "string" ? data.tag : "dalgrak", renotify: true, data: { url }
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of all) {
      if (new URL(client.url).origin === self.location.origin) { await client.focus(); if ("navigate" in client) await client.navigate(url).catch(() => undefined); return; }
    }
    await self.clients.openWindow(url);
  })());
});
