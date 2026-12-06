"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Hourglass,
  Sparkles,
  Users,
} from "lucide-react";

import { formatActivityTime } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { LocalNotification } from "@/lib/local/types";

// Dedicated inbox card for kind = "team_digest". Reads the structured
// payload minted by /api/cron/team-digest (see lib/db/queries/team-digest.ts
// for the shape) and renders expandable sections.
//
// Behaviour notes:
//   • The header row is the always-visible summary. Tapping it toggles
//     the expanded body AND fires mark-read on first interaction.
//   • Links inside the body (open team, jump to blocked / overdue task)
//     also fire mark-read so navigating away marks the row.
//   • Best-effort defensiveness: the payload comes from JSON storage,
//     so every field is read with type-narrowing helpers below. A
//     malformed digest (e.g. an old row from before this card existed)
//     renders the minimum header line and skips missing sections.

type BlockedItem = {
  id: string;
  title: string;
  assigneeName: string | null;
};

type OverdueItem = {
  id: string;
  title: string;
  assigneeName: string | null;
  dueDate: string;
};

type StalledOwner = {
  userId: string;
  name: string;
  stalledTaskCount: number;
};

type TargetProgress = {
  id: string;
  title: string;
  totalTasks: number;
  doneTasks: number;
};

type DigestPayload = {
  teamName: string;
  teamId: string | null;
  completedCount: number;
  completedSamples: string[];
  inProgressCount: number;
  blockedCount: number;
  blockedItems: BlockedItem[];
  overdueCount: number;
  overdueItems: OverdueItem[];
  stalledOwners: StalledOwner[];
  perTargetProgress: TargetProgress[];
  // Optional LLM polish layer — undefined when the cron ran without
  // an Anthropic API key, or when the call failed / returned null.
  // See lib/notifications/llm-summary.ts.
  summary: string | null;
  suggestions: string[];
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

function strList(o: Record<string, unknown> | null, k: string): string[] {
  if (!o) return [];
  const v = o[k];
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string");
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

function parsePayload(p: Record<string, unknown> | null): DigestPayload {
  return {
    teamName: str(p, "teamName") ?? "your team",
    teamId: str(p, "teamId"),
    completedCount: num(p, "completedCount"),
    completedSamples: strList(p, "completedSamples"),
    inProgressCount: num(p, "inProgressCount"),
    blockedCount: num(p, "blockedCount"),
    blockedItems: objList<BlockedItem>(p, "blockedItems", (r) => {
      const id = str(r, "id");
      const title = str(r, "title");
      if (!id || !title) return null;
      return { id, title, assigneeName: str(r, "assigneeName") };
    }),
    overdueCount: num(p, "overdueCount"),
    overdueItems: objList<OverdueItem>(p, "overdueItems", (r) => {
      const id = str(r, "id");
      const title = str(r, "title");
      const dueDate = str(r, "dueDate");
      if (!id || !title || !dueDate) return null;
      return { id, title, assigneeName: str(r, "assigneeName"), dueDate };
    }),
    stalledOwners: objList<StalledOwner>(p, "stalledOwners", (r) => {
      const userId = str(r, "userId");
      const name = str(r, "name");
      const c = num(r, "stalledTaskCount");
      if (!userId || !name) return null;
      return { userId, name, stalledTaskCount: c };
    }),
    perTargetProgress: objList<TargetProgress>(p, "perTargetProgress", (r) => {
      const id = str(r, "id");
      const title = str(r, "title");
      if (!id || !title) return null;
      return {
        id,
        title,
        totalTasks: num(r, "totalTasks"),
        doneTasks: num(r, "doneTasks"),
      };
    }),
    summary: str(p, "summary"),
    suggestions: strList(p, "suggestions"),
  };
}

export function TeamDigestCard({
  row,
  onInteract,
}: {
  row: LocalNotification;
  // Fired the first time the user engages — toggling expand, tapping a
  // link, anything. The parent uses this to mark-read.
  onInteract: () => void;
}) {
  const [open, setOpen] = useState(false);
  const d = parsePayload(row.payload);
  const unread = !row.readAt;

  const headerBits: string[] = [];
  headerBits.push(`${d.completedCount} done`);
  if (d.inProgressCount > 0) headerBits.push(`${d.inProgressCount} in progress`);
  if (d.blockedCount > 0) headerBits.push(`${d.blockedCount} blocked`);
  if (d.overdueCount > 0) headerBits.push(`${d.overdueCount} overdue`);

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
          className={cn(
            "mt-1.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full",
            "bg-sky-500",
          )}
        />
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              "text-sm leading-snug",
              unread ? "font-medium text-gray-900" : "text-gray-800",
            )}
          >
            {d.teamName} — weekly digest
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
        <div className="space-y-4 border-t border-gray-100 bg-white px-5 py-4">
          {d.summary || d.suggestions.length > 0 ? (
            <section className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-3">
              <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-sky-800">
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                AI summary
              </h4>
              {d.summary ? (
                <p className="text-sm leading-snug text-gray-900">{d.summary}</p>
              ) : null}
              {d.suggestions.length > 0 ? (
                <ul className="mt-2 space-y-1.5 text-sm text-gray-800">
                  {d.suggestions.map((s, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span
                        className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-sky-600"
                        aria-hidden
                      />
                      <span className="leading-snug">{s}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="mt-2 text-[11px] text-sky-700/80">
                Auto-generated from the data below — verify before acting.
              </p>
            </section>
          ) : null}

          {d.completedSamples.length > 0 ? (
            <Section
              icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />}
              label={`Completed (${d.completedCount})`}
            >
              <ul className="space-y-1 text-sm text-gray-700">
                {d.completedSamples.map((t, i) => (
                  <li key={i} className="truncate">
                    {t}
                  </li>
                ))}
                {d.completedCount > d.completedSamples.length ? (
                  <li className="text-xs text-gray-500">
                    + {d.completedCount - d.completedSamples.length} more
                  </li>
                ) : null}
              </ul>
            </Section>
          ) : null}

          {d.overdueItems.length > 0 ? (
            <Section
              icon={<AlertTriangle className="h-4 w-4 text-rose-600" />}
              label={`Overdue (${d.overdueCount})`}
            >
              <ul className="space-y-1.5 text-sm">
                {d.overdueItems.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/targets/${item.id}`}
                      onClick={tapLink}
                      className="block rounded-md px-2 py-1.5 -mx-2 hover:bg-rose-50"
                    >
                      <p className="truncate font-medium text-gray-900">
                        {item.title}
                      </p>
                      <p className="text-xs text-rose-700">
                        Due {new Date(item.dueDate).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          timeZone: "UTC",
                        })}
                        {item.assigneeName ? ` · ${item.assigneeName}` : ""}
                      </p>
                    </Link>
                  </li>
                ))}
                {d.overdueCount > d.overdueItems.length ? (
                  <li className="text-xs text-gray-500">
                    + {d.overdueCount - d.overdueItems.length} more
                  </li>
                ) : null}
              </ul>
            </Section>
          ) : null}

          {d.blockedItems.length > 0 ? (
            <Section
              icon={<Ban className="h-4 w-4 text-amber-700" />}
              label={`Blocked (${d.blockedCount})`}
            >
              <ul className="space-y-1.5 text-sm">
                {d.blockedItems.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/targets/${item.id}`}
                      onClick={tapLink}
                      className="block rounded-md px-2 py-1.5 -mx-2 hover:bg-amber-50"
                    >
                      <p className="truncate font-medium text-gray-900">
                        {item.title}
                      </p>
                      {item.assigneeName ? (
                        <p className="text-xs text-amber-800">
                          {item.assigneeName}
                        </p>
                      ) : null}
                    </Link>
                  </li>
                ))}
                {d.blockedCount > d.blockedItems.length ? (
                  <li className="text-xs text-gray-500">
                    + {d.blockedCount - d.blockedItems.length} more
                  </li>
                ) : null}
              </ul>
            </Section>
          ) : null}

          {d.stalledOwners.length > 0 ? (
            <Section
              icon={<Hourglass className="h-4 w-4 text-gray-500" />}
              label="Stalled 7+ days"
            >
              <ul className="space-y-1 text-sm text-gray-700">
                {d.stalledOwners.map((o) => (
                  <li key={o.userId}>
                    {o.name}{" "}
                    <span className="text-xs text-gray-500">
                      · {o.stalledTaskCount}{" "}
                      {o.stalledTaskCount === 1 ? "task" : "tasks"}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {d.perTargetProgress.length > 0 ? (
            <Section
              icon={<Users className="h-4 w-4 text-gray-500" />}
              label="Per target"
            >
              <ul className="space-y-2">
                {d.perTargetProgress.map((t) => {
                  const pct =
                    t.totalTasks === 0
                      ? 0
                      : Math.round((t.doneTasks / t.totalTasks) * 100);
                  return (
                    <li key={t.id}>
                      <Link
                        href={`/targets/${t.id}`}
                        onClick={tapLink}
                        className="block rounded-md px-2 py-1.5 -mx-2 hover:bg-gray-50"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-medium text-gray-900">
                            {t.title}
                          </p>
                          <span className="shrink-0 text-xs text-gray-500">
                            {t.doneTasks}/{t.totalTasks}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                          <div
                            className={cn(
                              "h-full rounded-full",
                              pct >= 80
                                ? "bg-emerald-500"
                                : pct >= 40
                                  ? "bg-sky-500"
                                  : "bg-gray-400",
                            )}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Section>
          ) : null}

          {d.teamId ? (
            <div className="pt-1">
              <Link
                href={`/settings/teams/${d.teamId}`}
                onClick={tapLink}
                className="inline-flex h-9 items-center rounded-md bg-[#2E7D45] px-3 text-sm font-medium text-white hover:bg-[#266b3a]"
              >
                Open team
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function Section({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
        {icon}
        {label}
      </h4>
      {children}
    </section>
  );
}
