"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { cn } from "@/lib/utils";

// Tiny window-event-driven toast system. No context, no provider, no portal —
// the host renders a fixed-position container that listens for "pacekeep:toast"
// events. Callers dispatch via `showToast({...})`. Auto-dismisses.
//
// We chose this over context+provider because mutation handlers live in dozens
// of files; wiring `useToast()` everywhere would be churn. Window events are
// the simplest decoupling that works.

export type ToastKind = "error" | "success" | "info";
export type ToastDetail = {
  kind?: ToastKind;
  message: string;
  durationMs?: number;
};

const EVENT = "pacekeep:toast";

export function showToast(detail: ToastDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ToastDetail>(EVENT, { detail }));
}

type Item = ToastDetail & { id: number; visible: boolean };

const KIND_STYLE: Record<ToastKind, string> = {
  error: "bg-rose-600 text-white",
  success: "bg-emerald-600 text-white",
  info: "bg-gray-900 text-white",
};

export function ToastHost() {
  const [items, setItems] = useState<Item[]>([]);

  useEffect(() => {
    function onToast(e: Event) {
      const detail = (e as CustomEvent<ToastDetail>).detail;
      if (!detail || typeof detail.message !== "string") return;
      const id = Date.now() + Math.random();
      const duration = detail.durationMs ?? 4000;
      setItems((prev) => [...prev, { ...detail, id, visible: true }]);
      // Fade then remove.
      setTimeout(() => {
        setItems((prev) =>
          prev.map((t) => (t.id === id ? { ...t, visible: false } : t)),
        );
      }, duration);
      setTimeout(() => {
        setItems((prev) => prev.filter((t) => t.id !== id));
      }, duration + 200);
    }
    window.addEventListener(EVENT, onToast);
    return () => window.removeEventListener(EVENT, onToast);
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4"
    >
      {items.map((t) => (
        <div
          key={t.id}
          className={cn(
            "pointer-events-auto flex max-w-sm items-start gap-2 rounded-lg px-4 py-3 text-sm shadow-lg transition-opacity duration-200",
            KIND_STYLE[t.kind ?? "info"],
            t.visible ? "opacity-100" : "opacity-0",
          )}
          role={t.kind === "error" ? "alert" : "status"}
        >
          {t.kind === "error" ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          ) : t.kind === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          ) : null}
          <p className="flex-1">{t.message}</p>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() =>
              setItems((prev) =>
                prev.map((x) =>
                  x.id === t.id ? { ...x, visible: false } : x,
                ),
              )
            }
            className="-m-1 grid h-6 w-6 place-items-center rounded-full hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

// Convenience wrapper used by the network-error path. Treat thrown promises
// from a mutation as a "couldn't save" event. The action's discriminated-
// union failure path (zod error etc.) does NOT go through this — it shows
// inline field errors instead.
//
// When the browser thinks we're offline, we give a slightly clearer
// message so the user understands the change wasn't lost in the void —
// it's waiting on their connection.
export function showNetworkErrorToast(message?: string): void {
  const offline =
    typeof navigator !== "undefined" && navigator.onLine === false;
  showToast({
    kind: "error",
    message:
      message ??
      (offline
        ? "You're offline. Your change wasn't saved — try again when you reconnect."
        : "Couldn't save. Check your connection and try again."),
  });
}
