"use client";

import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

// Top-bar workspace identifier. Two shapes:
//   - non-interactive label (default): no chevron, no click handler.
//   - interactive switcher: shown only when the user belongs to >1 workspace.
//
// The decorative chevron from Slice 2 was misleading — tapping did nothing,
// which made the pill read as a broken dropdown. It only appears now when
// there's an actual switcher behind it.
export function WorkspacePill({
  name,
  onClick,
}: {
  name: string;
  onClick?: () => void;
}) {
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  const interactive = typeof onClick === "function";

  const inner = (
    <>
      <span className="grid h-7 w-7 place-items-center rounded-md bg-[#2E7D45] text-xs font-semibold text-white">
        {initial}
      </span>
      <span className="max-w-40 truncate">{name}</span>
      {interactive ? (
        <ChevronDown className="h-4 w-4 text-gray-400" aria-hidden />
      ) : null}
    </>
  );

  const cls = cn(
    "inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white py-1 pr-2.5 text-sm font-medium text-gray-900 shadow-sm transition-colors",
    interactive ? "hover:border-gray-300 pl-1" : "pl-1",
  );

  if (interactive) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cls}
        aria-label={`Switch workspace (current: ${name})`}
      >
        {inner}
      </button>
    );
  }

  return (
    <div className={cls} aria-label={`Workspace: ${name}`}>
      {inner}
    </div>
  );
}
