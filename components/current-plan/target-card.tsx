"use client";

import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { StatusPill } from "@/components/ui/status-pill";
import { firstName, formatDueDate } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { LocalTarget } from "@/lib/local/types";

// Accepts LocalTarget — a strict superset of ClientTarget — so the
// list can hand IndexedDB rows in directly. The fields read here
// (id, title, status, dueDate, ownerName) are common to both shapes.
export function TargetCard({ target }: { target: LocalTarget }) {
  const due = target.dueDate ? formatDueDate(new Date(target.dueDate)) : null;

  return (
    <Link
      href={`/targets/${target.id}`}
      className="block rounded-2xl border border-gray-200 bg-white p-4 transition-colors hover:border-gray-300 active:bg-gray-50"
    >
      <div className="flex items-start justify-between gap-3">
        <p
          className={cn(
            "flex-1 text-[17px] font-semibold leading-snug text-gray-900",
            target.status === "done" &&
              "text-gray-500 line-through decoration-gray-300",
          )}
        >
          {target.title}
        </p>
        <StatusPill status={target.status} className="shrink-0" />
      </div>
      <div className="mt-3 flex items-center justify-between text-sm">
        <div className="flex items-center gap-2 text-gray-600">
          <Avatar
            name={target.ownerName}
            size="sm"
            unassigned={!target.ownerName}
          />
          <span>
            {target.ownerName ? firstName(target.ownerName) : "Unassigned"}
          </span>
        </div>
        {due ? (
          <span
            className={cn(
              "text-sm font-medium",
              due.tone === "danger" && "text-rose-600",
              due.tone === "warn" && "text-amber-700",
              due.tone === "neutral" && "text-gray-500",
            )}
          >
            {due.text}
          </span>
        ) : null}
      </div>
    </Link>
  );
}
