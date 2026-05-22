"use client";

import { useEffect } from "react";

// Registers the service worker on every page load. The SW now does more than
// push (offline shell cache), so we want it controlling the page early.
// Failures are silent — the app works fine without an SW; the offline page is
// progressive enhancement.
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;
    // Don't register in development — turbopack hot-reload + SW caching is
    // a footgun. The push flow in the preferences screen registers
    // explicitly when needed.
    if (process.env.NODE_ENV !== "production") return;

    const onLoad = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err) => {
        // Log once; never throw.
        console.warn("[sw] registration failed", err);
      });
    };
    if (document.readyState === "complete") onLoad();
    else window.addEventListener("load", onLoad, { once: true });

    return () => window.removeEventListener("load", onLoad);
  }, []);

  return null;
}
