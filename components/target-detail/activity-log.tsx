"use client";

import { Avatar } from "@/components/ui/avatar";
import { describeActivity } from "@/lib/activity/describe";
import { formatActivityTime } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { TargetActivityAction, TargetStatus } from "@prisma/client";
import type { LocalActivity } from "@/lib/local/types";

// Per-action color dot — matches the notification inbox treatment so the two
// surfaces feel related.
//   created       → emerald
//   status_changed→ tone of the *to* status (done = emerald, blocked = amber,
//                   in_progress = sky, todo = gray)
//   assigned      → sky
//   note_added    → gray
//   updated       → gray
function dotClass(action: TargetActivityAction, payload: Record<string, unknown> | null): string {
  if (action === "created") return "bg-emerald-500";
  if (action === "assigned") return "bg-sky-500";
  if (action === "note_added") return "bg-gray-400";
  if (action === "status_changed") {
    const to = (payload?.to as TargetStatus | undefined) ?? null;
    if (to === "done") return "bg-emerald-500";
    if (to === "blocked") return "bg-amber-500";
    if (to === "in_progress") return "bg-sky-500";
    return "bg-gray-400";
  }
  return "bg-gray-400";
}

// Accepts LocalActivity rows from the L3 read-model store. LocalActivity
// is a strict superset of the prior ClientActivityRow shape (adds
// targetId + workspaceId) so the rendered fields are unchanged.
export function ActivityLog({ rows }: { rows: LocalActivity[] }) {
  if (rows.length === 0) {
    return (
      <p className="rounded-md bg-gray-50 px-3 py-3 text-sm text-gray-500">
        No activity yet.
      </p>
    );
  }
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.id} className="flex items-start gap-3">
          <Avatar name={row.userName} size="sm" unassigned={!row.userName} />
          <div className="flex-1 text-sm leading-snug">
            <p className="flex items-center gap-2 text-gray-800">
              <span
                aria-hidden
                className={cn(
                  "inline-block h-2 w-2 shrink-0 rounded-full",
                  dotClass(row.action, row.payload),
                )}
              />
              <span>
                <span className="font-medium">{row.userName ?? "System"}</span>{" "}
                <span className="text-gray-600">
                  {describeActivity({
                    action: row.action,
                    payload: row.payload,
                    userName: row.userName,
                  }).toLowerCase()}
                </span>
              </span>
            </p>
            <p suppressHydrationWarning className="ml-4 mt-0.5 text-xs text-gray-500">
              {formatActivityTime(new Date(row.createdAt))}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
