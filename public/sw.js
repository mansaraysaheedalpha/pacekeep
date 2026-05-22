/* Pacekeep service worker — push + click handling.
 * Kept intentionally minimal: no offline cache yet (that's Slice 5).
 *
 * The server sends a JSON payload like:
 *   { title, body, url, tag?, unreadCount? }
 */

self.addEventListener("install", (event) => {
  // Activate immediately on first install so push works without a reload.
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    data = { title: "Pacekeep", body: event.data ? event.data.text() : "" };
  }

  const title = data.title || "Pacekeep";
  const body = data.body || "";
  const url = data.url || "/notifications";
  const tag = data.tag;

  const showPromise = self.registration.showNotification(title, {
    body,
    tag,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url },
  });

  // Update home-screen badge where supported. setAppBadge lives on the
  // ServiceWorkerGlobalScope's navigator in browsers that ship it.
  const badgePromise =
    typeof self.navigator !== "undefined" && "setAppBadge" in self.navigator
      ? typeof data.unreadCount === "number"
        ? self.navigator.setAppBadge(data.unreadCount).catch(() => {})
        : self.navigator.setAppBadge().catch(() => {})
      : Promise.resolve();

  event.waitUntil(Promise.all([showPromise, badgePromise]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/notifications";

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      // Focus an existing window if one is already pointing at the app.
      for (const client of clients) {
        if ("focus" in client) {
          try {
            await client.navigate(url);
            return client.focus();
          } catch (_) {
            /* fall through to openWindow */
          }
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(url);
      }
    })(),
  );
});
