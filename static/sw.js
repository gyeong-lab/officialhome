self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Network pass-through; ensures Android Chrome PWA installability
});

self.addEventListener("push", (event) => {
  let data = { title: "체온 공홈", body: "새 알림이 도착했습니다.", url: "/" };
  try {
    if (event.data) {
      data = Object.assign(data, event.data.json());
    }
  } catch (_) {}

  const options = {
    body: data.body || "",
    icon: data.icon || "/static/images/logo.jpg?v=20261120b",
    badge: "/static/images/logo.jpg?v=20261120b",
    data: { url: data.url || "/" },
  };
  event.waitUntil(self.registration.showNotification(data.title || "체온 공홈", options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          client.focus();
          if ("navigate" in client && targetUrl) {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
