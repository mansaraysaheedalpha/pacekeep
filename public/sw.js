/* Pacekeep service worker.
 *
 * Two concerns:
 *   1) Push notifications + click handling (from Slice 4).
 *   2) Offline app shell — a tiny set of static assets is pre-cached so that
 *      navigating to the app with no network shows /offline instead of the
 *      browser's default "no internet" error.
 *
 * Bump CACHE_VERSION whenever the shell changes; the activate handler deletes
 * older caches.
 */

const CACHE_VERSION = "v1";
const SHELL_CACHE = `pacekeep-shell-${CACHE_VERSION}`;

// Precached on install. Nothing per-user, nothing dynamic.
const SHELL_ASSETS = [
  "/offline",
  "/manifest.json",
  "/favicon.ico",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-192.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // Use addAll's all-or-nothing semantics — if any asset 404s in dev we
      // want to know rather than silently shipping a half-cached shell.
      await cache.addAll(SHELL_ASSETS).catch((err) => {
        console.warn("[sw] shell precache failed", err);
      });
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("pacekeep-") && k !== SHELL_CACHE)
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

// Routing decisions for fetch:
//   - Navigation (HTML doc request): network-first, fall back to /offline.
//   - Same-origin static asset matching a shell entry: cache-first.
//   - Anything else (API, server actions, _next chunks): pass through.
//
// We deliberately do NOT cache _next/* chunks or server-action responses.
// Server actions must always hit the network; stale chunks would break the
// app silently after a deploy.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigation request → HTML response.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          return response;
        } catch (_err) {
          const cache = await caches.open(SHELL_CACHE);
          const offline = await cache.match("/offline");
          if (offline) return offline;
          return new Response("Offline", { status: 503, statusText: "Offline" });
        }
      })(),
    );
    return;
  }

  // Cache-first for known shell assets.
  if (SHELL_ASSETS.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      })(),
    );
    return;
  }
  // Everything else: pass through (default network).
});

// --- Push ----------------------------------------------------------------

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
  const url =
    (event.notification.data && event.notification.data.url) || "/notifications";

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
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
