"use client";

import { ChevronDown } from "lucide-react";

// Visual workspace selector. In Slice 2 a user belongs to exactly one
// workspace, so this is decorative — the real switcher lands in Slice 3.
export function WorkspacePill({ name }: { name: string }) {
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <button
      type="button"
      className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white py-1 pl-1 pr-2.5 text-sm font-medium text-gray-900 shadow-sm transition-colors hover:border-gray-300"
      aria-label={`Workspace: ${name}`}
    >
      <span className="grid h-7 w-7 place-items-center rounded-md bg-[#2E7D45] text-xs font-semibold text-white">
        {initial}
      </span>
      <span className="max-w-[10rem] truncate">{name}</span>
      <ChevronDown className="h-4 w-4 text-gray-400" aria-hidden />
    </button>
  );
}
