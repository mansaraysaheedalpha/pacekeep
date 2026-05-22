"use client";

import { Avatar } from "@/components/ui/avatar";
import { describeActivity } from "@/lib/activity/describe";
import { formatActivityTime } from "@/lib/date";
import type { ClientActivityRow } from "./types";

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
              <span className="text-gray-600">
                {describeActivity({
                  action: row.action,
                  payload: row.payload,
                  userName: row.userName,
                }).toLowerCase()}
              </span>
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
