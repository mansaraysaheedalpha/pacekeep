/* Pacekeep service worker.
 *
 * Three concerns:
 *   1) Push notifications + click handling (Slice 4).
 *   2) Offline app shell — a tiny set of static assets is pre-cached.
 *   3) Stale-while-revalidate for navigation responses (Slice 5.2 / "L1"
 *      offline). Authenticated pages are cached after a successful network
 *      response. When the network is gone we serve the cached HTML and let
 *      the client-side OfflineIndicator banner tell the user that what
 *      they're seeing may be stale.
 *
 * Bump CACHE_VERSION whenever the shell changes; the activate handler
 * deletes older caches. Page-cache invalidation is also driven by the
 * client (caches.delete on sign-out and on workspace switch).
 *
 * What's deliberately NOT cached:
 *   - /api/*           — server endpoints. Must never go stale.
 *   - POST/PUT/PATCH   — mutations always hit the network.
 *   - /_next/data/*    — RSC payloads. Server actions live here.
 *   - /signin, /signup — auth pages should always be fresh; caching them
 *                        would risk showing the login form to a signed-in
 *                        user after the cookie expired.
 *
 * What IS cached:
 *   - shell assets (manifest, icons, /offline) — cache-first
 *   - /_next/static/* — cache-first (filenames are content-hashed, so
 *                       stale entries are orphaned, not poisonous)
 *   - other GET navigations — stale-while-revalidate
 */

const CACHE_VERSION = "v2";
const SHELL_CACHE = `pacekeep-shell-${CACHE_VERSION}`;
const PAGES_CACHE = `pacekeep-pages-${CACHE_VERSION}`;
const STATIC_CACHE = `pacekeep-static-${CACHE_VERSION}`;
const ALL_CACHES = [SHELL_CACHE, PAGES_CACHE, STATIC_CACHE];

// Pre-cached on install. Nothing per-user, nothing dynamic.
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

// Per-route cache cap — keeps the IndexedDB-backed Cache from growing
// without bound on a long-lived install.
const MAX_PAGE_ENTRIES = 40;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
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
          .filter((k) => k.startsWith("pacekeep-") && !ALL_CACHES.includes(k))
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

// --- helpers --------------------------------------------------------------

async function trimCache(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= max) return;
  // LRU-ish: oldest entries by insertion order. Cache API doesn't expose
  // timestamps, so this is a best-effort FIFO.
  const excess = keys.length - max;
  await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
}

function isAuthPage(url) {
  return url.pathname === "/signin" || url.pathname === "/signup";
}

function shouldCacheNavigation(url) {
  if (url.pathname.startsWith("/api/")) return false;
  if (url.pathname === "/offline") return false;
  if (isAuthPage(url)) return false;
  return true;
}

// Cross-message channel: the client can ask the SW to flush its page cache
// (e.g. on sign-out, workspace switch). One-shot, idempotent.
self.addEventListener("message", (event) => {
  if (!event.data || typeof event.data !== "object") return;
  if (event.data.type === "FLUSH_PAGE_CACHE") {
    event.waitUntil(caches.delete(PAGES_CACHE));
  }
});

// --- fetch routing --------------------------------------------------------

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigation requests → HTML responses.
  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request, url));
    return;
  }

  // Hashed Next.js static assets → cache-first (safe: hashed filenames).
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(handleStaticAsset(request));
    return;
  }

  // Known shell assets → cache-first.
  if (SHELL_ASSETS.includes(url.pathname)) {
    event.respondWith(handleShellAsset(request));
    return;
  }

  // Everything else (RSC payloads, API, etc.) — pass through.
});

async function handleNavigation(request, url) {
  // For auth pages and /api/*, always hit the network and never cache.
  if (!shouldCacheNavigation(url)) {
    try {
      return await fetch(request);
    } catch (_err) {
      const shell = await caches.open(SHELL_CACHE);
      const offline = await shell.match("/offline");
      return offline ?? new Response("Offline", { status: 503 });
    }
  }

  const cache = await caches.open(PAGES_CACHE);

  try {
    const response = await fetch(request);
    // Only cache full 200s — partial / redirected / error responses are
    // not useful as offline fallbacks.
    if (response.ok && response.status === 200 && response.type === "basic") {
      // Clone before reading. Cache.put consumes the body.
      cache.put(request, response.clone()).then(() => {
        trimCache(PAGES_CACHE, MAX_PAGE_ENTRIES).catch(() => {});
      });
    }
    return response;
  } catch (_err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    const shell = await caches.open(SHELL_CACHE);
    const offline = await shell.match("/offline");
    return offline ?? new Response("Offline", { status: 503 });
  }
}

async function handleStaticAsset(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone()).catch(() => {});
    return response;
  } catch (_err) {
    // No cached copy and no network — the page is going to look broken,
    // but there's nothing useful we can do here.
    throw _err;
  }
}

async function handleShellAsset(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone()).catch(() => {});
  return response;
}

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
