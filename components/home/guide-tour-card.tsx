"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GraduationCap, X } from "lucide-react";

// One-time "New here?" card on Today for people who haven't used the
// Guide yet. Dismissing hides it on this device; opening the Guide hides
// it everywhere (the server stops sending `newcomer`).
const KEY = "pacekeep.guide.tour-dismissed";

export function GuideTourCard() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      setShow(localStorage.getItem(KEY) !== "1");
    } catch {
      setShow(true);
    }
  }, []);
  if (!show) return null;
  function dismiss() {
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* ignore */
    }
    setShow(false);
  }
  return (
    <div className="relative mt-3 flex items-center gap-3 rounded-xl border border-[#2E7D45]/30 bg-[#2E7D45]/5 px-3 py-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#2E7D45] text-white">
        <GraduationCap className="h-5 w-5" />
      </span>
      <Link href="/guide" className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-gray-900">New here? Take the tour</span>
        <span className="block text-xs text-gray-600">The Guide shows you around, a little at a time.</span>
      </Link>
      <button type="button" onClick={dismiss} aria-label="Hide" className="grid h-8 w-8 place-items-center rounded-full text-gray-500 hover:bg-white">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
