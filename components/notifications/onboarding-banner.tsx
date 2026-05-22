"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Info, X } from "lucide-react";

const STORAGE_KEY = "pacekeep:inbox-onboarding-seen";

// Surfaces once that some notification kinds are OFF by default
// (notify_target_completed_by_other, notify_plan_activity). Dismisses on close
// or on the next mount where storage already says it was seen.
//
// localStorage chosen over a DB column to skip a migration for a single
// banner. Trade-off documented in PROJECT.md.
export function InboxOnboardingBanner() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === "1") return;
    } catch (_) {
      // Storage disabled — show once per visit, dismiss won't persist.
    }
    setShow(true);
  }, []);

  function dismiss() {
    setShow(false);
    try {
      window.localStorage.setItem(STORAGE_KEY, "1");
    } catch (_) {
      /* nothing to do */
    }
  }

  if (!show) return null;

  return (
    <aside
      role="status"
      className="mx-5 mt-3 flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 p-3"
    >
      <Info className="mt-0.5 h-5 w-5 shrink-0 text-sky-600" aria-hidden />
      <p className="flex-1 text-xs leading-snug text-sky-900">
        Some notification kinds are off by default.{" "}
        <Link
          href="/notifications/preferences"
          onClick={dismiss}
          className="font-semibold underline underline-offset-2"
        >
          Visit preferences
        </Link>{" "}
        to turn them on.
      </p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={dismiss}
        className="-m-1 grid h-7 w-7 place-items-center rounded-full text-sky-700 hover:bg-sky-100"
      >
        <X className="h-4 w-4" />
      </button>
    </aside>
  );
}
