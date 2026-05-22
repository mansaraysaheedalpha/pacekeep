"use client";

import { useEffect, useState } from "react";
import { Smartphone, X } from "lucide-react";

import { isStandalone } from "@/lib/pwa/platform";

const STORAGE_KEY = "pacekeep:install-hint-dismissed";

// Inline non-blocking hint on the Current Plan screen. Visible only when:
//   - the app isn't already running standalone, and
//   - the user hasn't dismissed it before (localStorage).
//
// Why localStorage and not a DB column: this is a per-device UX hint, not a
// per-account preference. A user might dismiss on their phone but still want
// it visible on a borrowed device. localStorage matches that intuition and
// avoids a migration for a single banner. (PROJECT.md notes the tradeoff.)
export function InstallHintBanner() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isStandalone()) return;
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === "1") return;
    } catch (_) {
      // Storage disabled (private mode etc.) — show the hint every visit.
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
      className="mx-5 mt-3 flex items-start gap-3 rounded-xl border border-[#2E7D45]/30 bg-[#2E7D45]/5 p-3"
    >
      <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[#2E7D45]" aria-hidden />
      <p className="flex-1 text-xs leading-snug text-gray-700">
        <span className="font-semibold text-gray-900">Tip:</span> install
        Pacekeep on your home screen for the best experience. See your Profile
        for instructions.
      </p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={dismiss}
        className="-m-1 grid h-7 w-7 place-items-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-700"
      >
        <X className="h-4 w-4" />
      </button>
    </aside>
  );
}
