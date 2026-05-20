"use client";

import { cn } from "@/lib/utils";

export const FILTERS = ["all", "mine", "due-this-week", "blocked", "done"] as const;
export type FilterKey = (typeof FILTERS)[number];

const LABELS: Record<FilterKey, string> = {
  all: "All",
  mine: "Mine",
  "due-this-week": "Due this week",
  blocked: "Blocked",
  done: "Done",
};

export function FilterChips({
  value,
  onChange,
}: {
  value: FilterKey;
  onChange: (k: FilterKey) => void;
}) {
  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <div className="flex gap-2 pb-1">
        {FILTERS.map((key) => {
          const active = key === value;
          return (
            <button
              type="button"
              key={key}
              onClick={() => onChange(key)}
              className={cn(
                "shrink-0 rounded-full border px-4 py-1.5 text-sm font-medium transition-colors",
                active
                  ? "border-gray-900 bg-gray-900 text-white"
                  : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
              )}
            >
              {LABELS[key]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
