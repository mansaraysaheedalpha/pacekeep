"use client";

import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

import { useOnlineStatus } from "@/lib/pwa/offline";

// Tiny persistent banner that pins to the very top of every page when the
// browser thinks we've lost connection. Visible above the sticky page
// header so the user always knows that what they're seeing may be a
// service-worker-cached snapshot from their last successful load.
//
// We delay the first paint by 250ms to avoid flashing the banner on
// initial-load racing the navigator.onLine read (some browsers report
// `false` for a few ms during a page load).
export function OfflineIndicator() {
  const online = useOnlineStatus();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (online) {
      setShow(false);
      return;
    }
    const t = window.setTimeout(() => setShow(true), 250);
    return () => window.clearTimeout(t);
  }, [online]);

  if (!show) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-[60] flex items-center justify-center gap-2 bg-gray-900 px-3 py-1.5 text-xs font-medium text-white shadow-sm"
    >
      <WifiOff className="h-3.5 w-3.5" aria-hidden />
      <span>You&apos;re offline — showing cached data. Edits will wait.</span>
    </div>
  );
}
