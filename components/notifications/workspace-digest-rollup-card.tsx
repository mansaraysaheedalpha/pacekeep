"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronRight,
  Layers,
  Sparkles,
} from "lucide-react";

import { formatActivityTime } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { LocalNotification } from "@/lib/local/types";

// Dedicated inbox card for kind = "workspace_digest_rollup". Reads the
// JSON payload minted by /api/cron/team-digest's pass 2 (see route.ts)
// and renders an inline expandable card: header row with totals, then
// per-team mini-rows on expand.
//
// Defensive payload parsing — same pattern as TeamDigestCard. A
// malformed entry skips just that team rather than crashing the card.

type TeamEntry = {
  teamId: string;
  teamName: string;
  completedCount: number;
  inProgressCount: number;
  blockedCount: number;
  overdueCount: number;
  stalledOwnerCount: number;
  summary: string | null;
};

type RollupPayload = {
  workspaceName: string;
  teams: TeamEntry[];
};

function str(o: Record<string, unknown> | null, k: string): string | null {
  if (!o) return null;
  const v = o[k];
  return typeof v === "string" ? v : null;
}

function num(o: Record<string, unknown> | null, k: string): number {
  if (!o) return 0;
  const v = o[k];
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function objList<T>(
  o: Record<string, unknown> | null,
  k: string,
  shape: (row: Record<string, unknown>) => T | null,
): T[] {
  if (!o) return [];
  const v = o[k];
  if (!Array.isArray(v)) return [];
  const out: T[] = [];
  for (const row of v) {
    if (row && typeof row === "object" && !Array.isArray(row)) {
      const parsed = shape(row as Record<string, unknown>);
      if (parsed) out.push(parsed);
    }
  }
  return out;
}

function parsePayload(p: Record<string, unknown> | null): RollupPayload {
  return {
    workspaceName: str(p, "workspaceName") ?? "your workspace",
    teams: objList<TeamEntry>(p, "teams", (r) => {
      const teamId = str(r, "teamId");
      const teamName = str(r, "teamName");
      if (!teamId || !teamName) return null;
      return {
        teamId,
        teamName,
        completedCount: num(r, "completedCount"),
        inProgressCount: num(r, "inProgressCount"),
        blockedCount: num(r, "blockedCount"),
        overdueCount: num(r, "overdueCount"),
        stalledOwnerCount: num(r, "stalledOwnerCount"),
        summary: str(r, "summary"),
      };
    }),
  };
}

export function WorkspaceDigestRollupCard({
  row,
  onInteract,
}: {
  row: LocalNotification;
  onInteract: () => void;
}) {
  const [open, setOpen] = useState(false);
  const d = parsePayload(row.payload);
  const unread = !row.readAt;

  // Totals across all teams in the rollup.
  const totals = d.teams.reduce(
    (acc, t) => ({
      done: acc.done + t.completedCount,
      blocked: acc.blocked + t.blockedCount,
      overdue: acc.overdue + t.overdueCount,
    }),
    { done: 0, blocked: 0, overdue: 0 },
  );

  const headerBits: string[] = [`${d.teams.length} ${d.teams.length === 1 ? "team" : "teams"}`];
  headerBits.push(`${totals.done} done`);
  if (totals.blocked > 0) headerBits.push(`${totals.blocked} blocked`);
  if (totals.overdue > 0) headerBits.push(`${totals.overdue} overdue`);

  function toggle() {
    setOpen((v) => !v);
    if (unread) onInteract();
  }

  function tapLink() {
    if (unread) onInteract();
  }

  return (
    <article
      className={cn(
        "border-b border-gray-100",
        unread ? "bg-emerald-50/40" : "bg-white",
      )}
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-start gap-3 px-5 py-4 text-left hover:bg-gray-50"
      >
        <span
          aria-hidden
          className="mt-1.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-700"
        >
          <Layers className="h-3 w-3" />
        </span>
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              "text-sm leading-snug",
              unread ? "font-medium text-gray-900" : "text-gray-800",
            )}
          >
            {d.workspaceName} — weekly rollup
          </p>
          <p className="mt-0.5 text-xs text-gray-500">
            Last 7 days: {headerBits.join(" · ")}
          </p>
          <p suppressHydrationWarning className="mt-0.5 text-xs text-gray-400">
            {formatActivityTime(new Date(row.createdAt))}
          </p>
        </div>
        <span className="mt-1 text-gray-400">
          {open ? (
            <ChevronDown className="h-4 w-4" aria-hidden />
          ) : (
            <ChevronRight className="h-4 w-4" aria-hidden />
          )}
        </span>
      </button>

      {open ? (
        <div className="border-t border-gray-100 bg-white px-5 py-4">
          {d.teams.length === 0 ? (
            <p className="text-sm text-gray-500">
              No team activity to show this week.
            </p>
          ) : (
            <ul className="space-y-3">
              {d.teams.map((t) => (
                <li key={t.teamId}>
                  <Link
                    href={`/settings/teams/${t.teamId}`}
                    onClick={tapLink}
                    className="block rounded-xl border border-gray-200 bg-white p-3 hover:bg-gray-50"
                  >
                    <p className="truncate text-sm font-medium text-gray-900">
                      {t.teamName}
                    </p>
                    <p className="mt-0.5 text-xs text-gray-500">
                      {teamRowLine(t)}
                    </p>
                    {t.summary ? (
                      <p className="mt-2 inline-flex items-start gap-1.5 rounded-md bg-sky-50 px-2 py-1.5 text-xs leading-snug text-gray-700">
                        <Sparkles
                          className="mt-0.5 h-3 w-3 shrink-0 text-sky-600"
                          aria-hidden
                        />
                        <span>{t.summary}</span>
                      </p>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </article>
  );
}

function teamRowLine(t: TeamEntry): string {
  const bits: string[] = [`${t.completedCount} done`];
  if (t.inProgressCount > 0) bits.push(`${t.inProgressCount} in progress`);
  if (t.blockedCount > 0) bits.push(`${t.blockedCount} blocked`);
  if (t.overdueCount > 0) bits.push(`${t.overdueCount} overdue`);
  if (t.stalledOwnerCount > 0) {
    bits.push(
      `${t.stalledOwnerCount} stalled ${t.stalledOwnerCount === 1 ? "owner" : "owners"}`,
    );
  }
  return bits.join(" · ");
}
