"use client";

import { Avatar } from "@/components/ui/avatar";
import { STATUS_LABEL } from "@/components/ui/status-pill";
import { formatActivityTime } from "@/lib/date";
import type { TargetStatusValue } from "@/lib/zod-schemas";
import type { ClientActivityRow } from "./types";

function describe(row: ClientActivityRow): string {
  switch (row.action) {
    case "created":
      return "created this target";
    case "status_changed": {
      const to = (row.payload?.to as TargetStatusValue | undefined) ?? null;
      if (to && to in STATUS_LABEL)
        return `changed status to ${STATUS_LABEL[to]}`;
      return "changed status";
    }
    case "assigned": {
      const to = row.payload?.to;
      if (to === null || to === undefined) return "unassigned this target";
      return "reassigned this target";
    }
    case "note_added":
      return "added notes";
    case "updated":
      return "updated this target";
    default:
      return "updated this target";
  }
}

export function ActivityLog({ rows }: { rows: ClientActivityRow[] }) {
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
            <p className="text-gray-800">
              <span className="font-medium">{row.userName ?? "System"}</span>{" "}
              <span className="text-gray-600">{describe(row)}</span>
            </p>
            <p className="mt-0.5 text-xs text-gray-500">
              {formatActivityTime(new Date(row.createdAt))}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
