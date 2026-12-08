"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import {
  subscribePushAction,
  unsubscribePushAction,
  updatePreferencesAction,
} from "@/app/_actions/notifications";
import { cn } from "@/lib/utils";

type Prefs = {
  pushEnabled: boolean;
  hasPushSubscription: boolean;
  notifyTargetAssigned: boolean;
  notifyTargetDueSoon: boolean;
  notifyTargetOverdue: boolean;
  notifyTargetCompletedByOther: boolean;
  notifyCreativeBriefStatus: boolean;
  notifyPlanActivity: boolean;
  notifyTeamDigest: boolean;
  notifyWorkspaceDigestRollup: boolean;
};

type PerKindKey = Exclude<keyof Prefs, "pushEnabled" | "hasPushSubscription">;

// v2: target-level assignment/due/overdue notifications are gone (no
// individual owner on a target anymore). The remaining target-level
// toggle is "completed by other" — tied to the creator, which still
// makes sense. Task notifications share the same per-kind toggles
// internally; the UI label just says "target" for back-compat with
// the existing copy semantics. Plan-activity rows have no source
// anymore (plans retired) so the toggle is hidden too.
const PER_KIND_ROWS: { key: PerKindKey; label: string; hint?: string }[] = [
  { key: "notifyCreativeBriefStatus", label: "A creative brief I own or am assigned changes status" },
  { key: "notifyTargetAssigned", label: "A task is assigned to me" },
  { key: "notifyTargetDueSoon", label: "One of my tasks is due tomorrow" },
  { key: "notifyTargetOverdue", label: "One of my tasks becomes overdue" },
  {
    key: "notifyTargetCompletedByOther",
    label: "A target I created is marked done",
  },
  {
    key: "notifyTeamDigest",
    label: "Weekly team digest",
    hint: "Mondays — sent only if you're a team admin",
  },
  {
    key: "notifyWorkspaceDigestRollup",
    label: "Weekly workspace rollup",
    hint: "Mondays — opt-in bundle of every team's digest (workspace admins)",
  },
];

// applicationServerKey wants an ArrayBuffer (or BufferSource backed by one);
// the Uint8Array we build here is sliced from a fresh ArrayBuffer to keep
// TypeScript happy under lib.dom's stricter typing.
function urlBase64ToApplicationServerKey(base64: string): ArrayBuffer {
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const std = padded.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(std);
  const buf = new ArrayBuffer(raw.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) view[i] = raw.charCodeAt(i);
  return buf;
}

type PushState = "unknown" | "unsupported" | "denied" | "prompt" | "granted";

// Notification.permission returns "default" — the browser's spelling of "not
// asked yet". Translate to our internal "prompt" so the union stays tidy.
function readPermissionState(): PushState {
  if (typeof Notification === "undefined") return "unsupported";
  const p = Notification.permission;
  return p === "default" ? "prompt" : p;
}

export function PreferencesScreen({
  initialPrefs,
  vapidPublicKey,
}: {
  initialPrefs: Prefs;
  vapidPublicKey: string | null;
}) {
  const router = useRouter();
  const [prefs, setPrefs] = useState(initialPrefs);
  const [, startTransition] = useTransition();
  const [pushState, setPushState] = useState<PushState>("unknown");
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      setPushState("unsupported");
      return;
    }
    setPushState(readPermissionState());
  }, []);

  function patch(part: Partial<Prefs>) {
    setPrefs((prev) => ({ ...prev, ...part }));
  }

  function persistKind(key: PerKindKey, value: boolean) {
    patch({ [key]: value } as Partial<Prefs>);
    startTransition(async () => {
      await updatePreferencesAction({ [key]: value });
      router.refresh();
    });
  }

  async function enablePush() {
    setPushError(null);
    if (!vapidPublicKey) {
      setPushError("Push isn't configured on the server yet.");
      return;
    }
    if (pushState === "unsupported") {
      setPushError("Your browser doesn't support push notifications.");
      return;
    }

    const permission = await Notification.requestPermission();
    setPushState(permission === "default" ? "prompt" : permission);
    if (permission !== "granted") {
      setPushError(
        permission === "denied"
          ? "Notifications are blocked. Enable them in your browser settings."
          : "Permission was dismissed.",
      );
      return;
    }

    try {
      const registration = await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
      });
      await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToApplicationServerKey(vapidPublicKey),
      });
      const json = subscription.toJSON();
      const res = await subscribePushAction({
        endpoint: json.endpoint ?? "",
        expirationTime: json.expirationTime ?? null,
        keys: {
          p256dh: json.keys?.p256dh ?? "",
          auth: json.keys?.auth ?? "",
        },
      });
      if (!res.ok) {
        setPushError("Could not save the subscription. Try again.");
        return;
      }
      patch({ pushEnabled: true, hasPushSubscription: true });
      router.refresh();
    } catch (err) {
      console.error("[push] enable failed", err);
      setPushError("Could not enable push notifications.");
    }
  }

  async function disablePush() {
    setPushError(null);
    // Optimistic.
    patch({ pushEnabled: false, hasPushSubscription: false });
    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const sub = await reg?.pushManager.getSubscription();
        await sub?.unsubscribe().catch(() => {});
      }
    } catch (_err) {
      // ignore — we still clear the server-side subscription
    }
    startTransition(async () => {
      await unsubscribePushAction();
      router.refresh();
    });
  }

  return (
    <main id="main" tabIndex={-1} className="flex min-h-screen flex-col bg-gray-50 pb-12">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-gray-100 bg-gray-50/95 px-3 py-3 backdrop-blur">
        <Link
          href="/notifications"
          aria-label="Back"
          className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 text-center text-sm font-semibold text-gray-800">
          Notification preferences
        </h1>
        <span className="w-10" aria-hidden />
      </header>

      <div className="space-y-6 px-5 py-5">
        <section className="rounded-2xl border border-gray-200 bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1">
              <p className="text-sm font-semibold text-gray-900">
                Push notifications
              </p>
              <p className="mt-0.5 text-xs text-gray-500">
                Allow this app to send notifications to your device.
              </p>
            </div>
            <Toggle
              checked={prefs.pushEnabled && prefs.hasPushSubscription}
              onChange={(next) => (next ? enablePush() : disablePush())}
              disabled={pushState === "unsupported"}
            />
          </div>
          {pushError ? (
            <p className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {pushError}
            </p>
          ) : null}
          {pushState === "unsupported" ? (
            <p className="mt-3 rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-600">
              Your browser doesn&apos;t support push notifications. The inbox at{" "}
              <Link href="/notifications" className="underline">
                /notifications
              </Link>{" "}
              still works.
            </p>
          ) : null}
          {pushState === "denied" ? (
            <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Notifications are blocked in your browser. Enable them in site
              settings to receive push.
            </p>
          ) : null}
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white">
          <div className="px-4 py-3">
            <p className="text-sm font-semibold text-gray-900">Notify me when…</p>
          </div>
          <ul className="divide-y divide-gray-100">
            {PER_KIND_ROWS.map((row) => (
              <li key={row.key} className="flex items-start gap-3 px-4 py-3">
                <div className="flex-1">
                  <p className="text-sm text-gray-800">{row.label}</p>
                  {row.hint ? (
                    <p className="mt-0.5 text-xs text-gray-500">{row.hint}</p>
                  ) : null}
                </div>
                <Toggle
                  checked={prefs[row.key]}
                  onChange={(next) => persistKind(row.key, next)}
                />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}

function Toggle({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors",
        checked ? "bg-[#2E7D45]" : "bg-gray-300",
        disabled ? "cursor-not-allowed opacity-50" : "",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute top-0.5 inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-5.5" : "translate-x-0.5",
        )}
      />
    </button>
  );
}
