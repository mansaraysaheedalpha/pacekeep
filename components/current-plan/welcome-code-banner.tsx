"use client";

import { useEffect, useState } from "react";
import { Check, Copy, X } from "lucide-react";

// Surfaces the workspace's first/active join code to admins on the Current
// Plan home screen so a brand-new tenant founder can copy it without
// navigating to Settings. Dismissed per (user-device, workspace) via
// localStorage so we don't impose a migration for a single banner — same
// pattern as InstallHintBanner and InboxOnboardingBanner. PROJECT.md
// documents the trade-off.
//
// The banner is gated server-side (admin + has-active-code) and client-side
// (not dismissed). Dismissing in one workspace doesn't affect others; the
// storage key includes the workspace id.

function storageKey(workspaceId: string): string {
  return `pacekeep:welcome-code-dismissed:${workspaceId}`;
}

export function WelcomeCodeBanner({
  workspaceId,
  code,
}: {
  workspaceId: string;
  code: string;
}) {
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (window.localStorage.getItem(storageKey(workspaceId)) === "1") return;
    } catch (_) {
      // Storage disabled — show until they dismiss this session.
    }
    setShow(true);
  }, [workspaceId]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (_err) {
      // Older browsers / insecure contexts: silently fail. The code is still
      // visible — the user can long-press to select and copy manually.
    }
  }

  function dismiss() {
    setShow(false);
    try {
      window.localStorage.setItem(storageKey(workspaceId), "1");
    } catch (_) {
      /* nothing to do */
    }
  }

  if (!show) return null;

  return (
    <aside
      role="status"
      className="mx-5 mt-3 rounded-xl border border-[#2E7D45]/30 bg-[#2E7D45]/5 p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-gray-900">
            Share with your team
          </p>
          <p className="mt-0.5 text-xs text-gray-600">
            Send this invite code to teammates. They&apos;ll enter it at sign-up
            to join your workspace.
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={dismiss}
          className="-m-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-gray-500 hover:bg-white/60 hover:text-gray-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <button
        type="button"
        onClick={copy}
        aria-label={`Copy invite code ${code}`}
        className="mt-3 flex w-full items-center justify-between gap-3 rounded-lg border border-[#2E7D45]/30 bg-white px-3 py-2.5 text-left transition-colors hover:border-[#2E7D45]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D45]/40"
      >
        <span className="font-mono text-base font-semibold tracking-wider text-gray-900">
          {code}
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium ${
            copied
              ? "bg-emerald-50 text-emerald-700"
              : "bg-gray-100 text-gray-700"
          }`}
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5" aria-hidden />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden />
              Copy
            </>
          )}
        </span>
      </button>
    </aside>
  );
}
