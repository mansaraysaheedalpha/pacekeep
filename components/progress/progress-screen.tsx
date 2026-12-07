import Link from "next/link";
import { AlertTriangle, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { firstName, formatDateRange, formatDueDate } from "@/lib/date";
import {
  percentDone,
  type StatusCounts,
  type WorkspaceProgress,
} from "@/lib/db/queries/progress";
import type { TaskStatus } from "@prisma/client";

// Leadership dashboard. Server-rendered and read-only: shows overall
// completion, each target's progress with its task list, and a
// per-person breakdown. Status changes happen on the task itself.

const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "Not started",
  in_progress: "In progress",
  done: "Done",
  blocked: "Blocked",
};

const STATUS_DOT: Record<TaskStatus, string> = {
  todo: "bg-gray-300",
  in_progress: "bg-sky-500",
  done: "bg-[#2E7D45]",
  blocked: "bg-amber-500",
};

function StackedBar({ c, className }: { c: StatusCounts; className?: string }) {
  const seg = (n: number) => (c.total === 0 ? 0 : (n / c.total) * 100);
  return (
    <div
      className={cn("flex h-2 w-full overflow-hidden rounded-full bg-gray-100", className)}
      role="img"
      aria-label={`${c.done} of ${c.total} done, ${c.inProgress} in progress, ${c.blocked} blocked`}
    >
      <div className="bg-[#2E7D45]" style={{ width: `${seg(c.done)}%` }} />
      <div className="bg-sky-500" style={{ width: `${seg(c.inProgress)}%` }} />
      <div className="bg-amber-500" style={{ width: `${seg(c.blocked)}%` }} />
    </div>
  );
}

function Stat({
  label,
  value,
  dot,
  danger,
}: {
  label: string;
  value: number;
  dot?: string;
  danger?: boolean;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-xs text-gray-500">
        {dot ? <span className={cn("h-2 w-2 rounded-full", dot)} /> : null}
        {danger ? <AlertTriangle className="h-3 w-3 text-red-600" /> : null}
        {label}
      </div>
      <div
        className={cn(
          "mt-0.5 text-xl font-semibold tabular-nums",
          danger && value > 0 ? "text-red-600" : "text-gray-900",
        )}
      >
        {value}
      </div>
    </div>
  );
}

export function ProgressScreen({
  workspaceName,
  teams,
  selectedTeamId,
  progress,
}: {
  workspaceName: string;
  teams: { id: string; name: string }[];
  selectedTeamId: string | null;
  progress: WorkspaceProgress;
}) {
  const { overall, targets, people } = progress;
  const pct = percentDone(overall);

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-24">
      <header className="px-5 pt-6">
        <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
          {workspaceName}
        </p>
        <h1 className="text-2xl font-semibold text-gray-900">Progress</h1>
      </header>

      {teams.length > 1 ? (
        <nav aria-label="Filter by team" className="mt-4 flex gap-2 overflow-x-auto px-5">
          {[{ id: null, name: "All teams" }, ...teams].map((t) => {
            const active = t.id === selectedTeamId;
            return (
              <Link
                key={t.id ?? "all"}
                href={t.id ? `/progress?team=${t.id}` : "/progress"}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-1 text-sm",
                  active
                    ? "border-[#2E7D45] bg-[#2E7D45] text-white"
                    : "border-gray-200 bg-white text-gray-700",
                )}
              >
                {t.name}
              </Link>
            );
          })}
        </nav>
      ) : null}

      {overall.total === 0 ? (
        <section className="mx-5 mt-6 rounded-xl border border-dashed border-gray-300 bg-white p-6 text-center">
          <p className="font-medium text-gray-900">No tasks to track yet</p>
          <p className="mt-1 text-sm text-gray-500">
            Add projects and tasks to a team, and their progress will show up here.
          </p>
        </section>
      ) : (
        <>
          <section className="mx-5 mt-5 rounded-xl border border-gray-200 bg-white p-4">
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-gray-500">Overall completion</span>
              <span className="text-sm text-gray-500">
                {overall.done} of {overall.total} tasks
              </span>
            </div>
            <div className="mt-1 text-4xl font-semibold tabular-nums text-gray-900">
              {pct}%
            </div>
            <StackedBar c={overall} className="mt-3 h-3" />
          </section>

          <section className="mx-5 mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
            <Stat label="Done" value={overall.done} dot={STATUS_DOT.done} />
            <Stat label="In progress" value={overall.inProgress} dot={STATUS_DOT.in_progress} />
            <Stat label="Not started" value={overall.todo} dot={STATUS_DOT.todo} />
            <Stat label="Blocked" value={overall.blocked} dot={STATUS_DOT.blocked} />
            <Stat label="Overdue" value={overall.overdue} danger />
          </section>
        </>
      )}

      {targets.length > 0 ? (
        <section className="mt-6 px-5">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Projects
          </h2>
          <ul className="space-y-3">
            {targets.map((t) => {
              const tp = percentDone(t.counts);
              return (
                <li key={t.id} className="rounded-xl border border-gray-200 bg-white">
                  <Link href={`/targets/${t.id}`} className="block px-4 pt-3 pb-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-gray-900">{t.title}</p>
                        <p className="text-xs text-gray-500">
                          {[
                            t.teamName,
                            t.startsOn && t.endsOn ? formatDateRange(t.startsOn, t.endsOn) : null,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "No dates"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums text-gray-900">
                        {t.counts.total > 0 ? `${tp}%` : STATUS_LABEL[t.status]}
                        <ChevronRight className="h-4 w-4 text-gray-400" />
                      </div>
                    </div>
                    {t.counts.total > 0 ? (
                      <>
                        <StackedBar c={t.counts} className="mt-2" />
                        <p className="mt-1.5 text-xs text-gray-500">
                          {t.counts.done}/{t.counts.total} done
                          {t.counts.inProgress ? ` · ${t.counts.inProgress} in progress` : ""}
                          {t.counts.blocked ? ` · ${t.counts.blocked} blocked` : ""}
                          {t.counts.overdue ? (
                            <span className="text-red-600"> · {t.counts.overdue} overdue</span>
                          ) : null}
                        </p>
                      </>
                    ) : null}
                  </Link>

                  {t.tasks.length > 0 ? (
                    <ul className="divide-y divide-gray-100 border-t border-gray-100">
                      {t.tasks.map((task) => (
                        <li key={task.id}>
                          <Link
                            href={`/tasks/${task.id}`}
                            className="flex items-start gap-3 px-4 py-2.5 hover:bg-gray-50"
                          >
                            <span
                              className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", STATUS_DOT[task.status])}
                              aria-hidden
                            />
                            <div className="min-w-0 flex-1">
                              <p
                                className={cn(
                                  "text-sm",
                                  task.status === "done" ? "text-gray-500 line-through" : "text-gray-900",
                                )}
                              >
                                {task.title}
                              </p>
                              {task.status === "blocked" && task.blockedReason ? (
                                <p className="text-xs text-amber-800">Blocked: {task.blockedReason}</p>
                              ) : null}
                              <p className="text-xs text-gray-500">
                                {STATUS_LABEL[task.status]}
                                {" · "}
                                {task.assignees.length
                                  ? task.assignees.map((a) => firstName(a.name)).join(", ")
                                  : "Unassigned"}
                                {task.dueDate && task.status !== "done" ? (
                                  <span className={task.overdue ? "text-red-600" : undefined}>
                                    {" · "}
                                    {formatDueDate(task.dueDate).text}
                                  </span>
                                ) : null}
                              </p>
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {people.length > 0 ? (
        <section className="mt-6 px-5">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
            By person
          </h2>
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {people.map((p) => (
              <li key={p.userId} className="px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate font-medium text-gray-900">{p.name}</span>
                  <span className="shrink-0 text-sm tabular-nums text-gray-700">
                    {p.counts.done}/{p.counts.total} done
                  </span>
                </div>
                <StackedBar c={p.counts} className="mt-2" />
                <p className="mt-1 text-xs text-gray-500">
                  {p.counts.inProgress} in progress · {p.counts.todo} not started
                  {p.counts.blocked ? ` · ${p.counts.blocked} blocked` : ""}
                  {p.counts.overdue ? (
                    <span className="text-red-600"> · {p.counts.overdue} overdue</span>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
