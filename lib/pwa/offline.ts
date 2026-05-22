"use client";

import { useEffect, useState } from "react";

// Reactive online/offline status. `navigator.onLine` is famously imperfect
// (it reports "online" any time you have a network interface, even if the
// upstream is dead) but it's good enough for an "are you offline?" banner.
//
// We listen to the standard `online` / `offline` window events. The initial
// state hydrates to `true` on the server so SSR rendering matches a typical
// online client; the first effect tick corrects it if the browser disagrees.
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    // navigator.onLine isn't reliable but it's the best we have.
    setOnline(navigator.onLine);

    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  return online;
}

// Tell the service worker to flush its per-page cache. Called when the user
// signs out or switches workspaces — without this, a future offline view
// could surface another account's / workspace's last-rendered HTML.
//
// The SW listens for { type: "FLUSH_PAGE_CACHE" } messages. If the SW isn't
// registered yet (dev mode, unsupported browser) this is a no-op.
export async function flushPageCache(): Promise<void> {
  if (typeof navigator === "undefined") return;
  if (!("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    reg?.active?.postMessage({ type: "FLUSH_PAGE_CACHE" });
  } catch (_) {
    // best-effort
  }
}
