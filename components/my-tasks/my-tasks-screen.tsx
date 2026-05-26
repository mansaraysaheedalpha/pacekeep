"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  ListChecks,
} from "lucide-react";

import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { NotificationBellPresentation } from "@/components/notifications/notification-bell-presentation";
import { cn } from "@/lib/utils";
import { formatDueDate, todayUtc } from "@/lib/date";
import { dispatchMutation } from "@/lib/offline/drain";
import {
  useLocalTargetTitlesForWorkspace,
  useLocalTasksForUser,
} from "@/lib/local/hooks";
import type { LocalTask } from "@/lib/local/types";
import type { TaskStatusValue } from "@/lib/zod-schemas";

// "My tasks" home view. Cross-target list of every task assigned to
// the current user in this workspace, bucketed by urgency:
//
//   Overdue   — due in the past, not done
//   Today     — due today
//   This week — due in the next 7 days (excluding today)
//   Later     — due more than 7 days out
//   Unscheduled — no due date set
//   Done      — collapsed by default, most-recently-completed first
//
// Each row: quick-toggle circle (todo↔done), title, parent target,
// due time if set. Tap the body to land on the parent target detail.

export type MyTaskRow = {
  id: string;
  targetId: string;
  targetTitle: string;
  teamName: string | null;
  title: string;
  status: TaskStatusValue;
  dueDate: string | null;
  dueTime: string | null;
  completedAt: string | null;
};

type Bucket = {
  key: "overdue" | "today" | "week" | "later" | "unscheduled";
  label: string;
  tone: "danger" | "warn" | "neutral";
  items: MyTaskRow[];
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function bucketForTask(
  task: MyTaskRow,
  todayMs: number,
): Bucket["key"] {
  if (!task.dueDate) return "unscheduled";
  // dueDate is stored as UTC midnight; compare as UTC dates.
  const day = new Date(task.dueDate);
  const dayMs = Date.UTC(
    day.getUTCFullYear(),
    day.getUTCMonth(),
    day.getUTCDate(),
  );
  const diffDays = Math.round((dayMs - todayMs) / MS_PER_DAY);
  if (diffDays < 0) return "overdue";
  if (diffDays === 0) return "today";
  if (diffDays <= 7) return "week";
  return "later";
}

function sortInBucket(a: MyTaskRow, b: MyTaskRow): number {
  // Earliest due date first; nulls go to the end.
  const ad = a.dueDate ? new Date(a.dueDate).getTime() : Infinity;
  const bd = b.dueDate ? new Date(b.dueDate).getTime() : Infinity;
  if (ad !== bd) return ad - bd;
  // Tie-break on due time if both have one.
  if (a.dueTime && b.dueTime && a.dueTime !== b.dueTime) {
    return a.dueTime.localeCompare(b.dueTime);
  }
  if (a.dueTime && !b.dueTime) return -1;
  if (!a.dueTime && b.dueTime) return 1;
  return 0;
}

export function MyTasksScreen({
  workspaceName,
  initialTasks,
  initialTargetTitles,
  initialTargetTeamNames,
  currentUserId,
  workspaceId,
  unreadCount = 0,
}: {
  workspaceName: string;
  // L3: server-rendered seed for first paint. After mount, the hooks
  // own the data — the L2 dispatcher's predicted-apply writes the
  // task store and the title map re-derives from the targets store.
  initialTasks: LocalTask[];
  initialTargetTitles: Record<string, string>;
  // Static lookup by targetId. Team names rarely change mid-session
  // and there's no team store in L3 (yet), so we render whatever the
  // server passed at first paint. Tasks whose target has no team
  // (legacy v1 plan-only targets) get null and the row hides the
  // team chip rather than rendering "in <target> · ".
  initialTargetTeamNames: Record<string, string | null>;
  currentUserId: string;
  workspaceId: string;
  unreadCount?: number;
}) {
  const router = useRouter();
  const [doneOpen, setDoneOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const liveTasks = useLocalTasksForUser(
    workspaceId,
    currentUserId,
    initialTasks,
  );
  const titles = useLocalTargetTitlesForWorkspace(
    workspaceId,
    initialTargetTitles,
  );

  const tasks = useMemo<MyTaskRow[]>(
    () =>
      liveTasks.map((t) => ({
        id: t.id,
        targetId: t.targetId,
        targetTitle: titles[t.targetId] ?? "",
        teamName: initialTargetTeamNames[t.targetId] ?? null,
        title: t.title,
        status: t.status,
        dueDate: t.dueDate,
        dueTime: t.dueTime,
        completedAt: t.completedAt,
      })),
    [liveTasks, titles, initialTargetTeamNames],
  );

  const { active, done, buckets } = useMemo(() => {
    const todayMs = todayUtc().getTime();
    const a: MyTaskRow[] = [];
    const d: MyTaskRow[] = [];
    for (const t of tasks) {
      if (t.status === "done") d.push(t);
      else a.push(t);
    }
    d.sort((x, y) => {
      const xc = x.completedAt ? new Date(x.completedAt).getTime() : 0;
      const yc = y.completedAt ? new Date(y.completedAt).getTime() : 0;
      return yc - xc;
    });

    const map: Record<Bucket["key"], MyTaskRow[]> = {
      overdue: [],
      today: [],
      week: [],
      later: [],
      unscheduled: [],
    };
    for (const t of a) {
      map[bucketForTask(t, todayMs)].push(t);
    }
    for (const k of Object.keys(map) as Bucket["key"][]) {
      map[k].sort(sortInBucket);
    }

    const b: Bucket[] = [];
    if (map.overdue.length > 0) {
      b.push({
        key: "overdue",
        label: "Overdue",
        tone: "danger",
        items: map.overdue,
      });
    }
    if (map.today.length > 0) {
      b.push({ key: "today", label: "Today", tone: "warn", items: map.today });
    }
    if (map.week.length > 0) {
      b.push({
        key: "week",
        label: "This week",
        tone: "neutral",
        items: map.week,
      });
    }
    if (map.later.length > 0) {
      b.push({
        key: "later",
        label: "Later",
        tone: "neutral",
        items: map.later,
      });
    }
    if (map.unscheduled.length > 0) {
      b.push({
        key: "unscheduled",
        label: "Unscheduled",
        tone: "neutral",
        items: map.unscheduled,
      });
    }
    return { active: a, done: d, buckets: b };
  }, [tasks]);

  async function onQuickToggle(t: MyTaskRow) {
    if (busyId) return;
    setBusyId(t.id);
    const next: TaskStatusValue = t.status === "done" ? "todo" : "done";
    try {
      const res = await dispatchMutation({
        action: "updateTaskStatus",
        args: { id: t.id, status: next },
        userId: currentUserId,
        workspaceId,
        targetId: t.targetId,
        planId: null,
      });
      if (res.kind === "conflict") {
        showNetworkErrorToast(res.error);
        return;
      }
      if (res.kind === "queued") {
        showToast({
          kind: "info",
          message: "Saved locally — will sync when you reconnect.",
        });
      }
      router.refresh();
    } catch (_err) {
      showNetworkErrorToast();
    } finally {
      setBusyId(null);
    }
  }

  const hasNothing = active.length === 0 && done.length === 0;

  return (
    <main
      id="main"
      tabIndex={-1}
      className="flex min-h-screen flex-col bg-gray-50 pb-20"
    >
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-100 bg-gray-50/95 px-3 py-3 backdrop-blur">
        <Link
          href="/"
          aria-label="Back"
          className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <span className="text-sm font-medium text-gray-700">
          {workspaceName}
        </span>
        <NotificationBellPresentation unread={unreadCount} />
      </header>

      <section className="px-5 pt-5">
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-gray-900">
          My tasks
        </h1>
        <p className="mt-1 text-sm text-gray-500">
          {active.length === 0
            ? "Nothing on your plate right now."
            : `${active.length} ${active.length === 1 ? "task" : "tasks"} to handle`}
        </p>
      </section>

      {hasNothing ? (
        <section className="mt-8 px-5">
          <div className="rounded-2xl border border-dashed border-gray-200 bg-white px-4 py-10 text-center">
            <ListChecks className="mx-auto h-6 w-6 text-gray-400" />
            <p className="mt-2 text-sm font-medium text-gray-900">
              No tasks assigned to you
            </p>
            <p className="mt-1 text-xs text-gray-500">
              Tasks created on targets and assigned to you will show up here.
            </p>
          </div>
        </section>
      ) : (
        <>
          {buckets.map((b) => (
            <BucketSection
              key={b.key}
              bucket={b}
              busyId={busyId}
              onToggle={onQuickToggle}
            />
          ))}
          {active.length === 0 ? (
            <section className="mt-8 px-5">
              <p className="rounded-2xl border border-dashed border-emerald-200 bg-emerald-50 px-4 py-8 text-center text-sm font-medium text-emerald-800">
                You&apos;re all caught up.
              </p>
            </section>
          ) : null}

          {done.length > 0 ? (
            <section className="mt-6 px-5">
              <button
                type="button"
                onClick={() => setDoneOpen((v) => !v)}
                className="flex w-full items-center justify-between rounded-lg py-2 text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-700"
              >
                <span>
                  Done · {done.length}
                </span>
                {doneOpen ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>
              {doneOpen ? (
                <ul className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
                  {done.map((t, i) => (
                    <TaskItem
                      key={t.id}
                      task={t}
                      busy={busyId === t.id}
                      onToggle={onQuickToggle}
                      borderTop={i !== 0}
                    />
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
        </>
      )}
    </main>
  );
}

function BucketSection({
  bucket,
  busyId,
  onToggle,
}: {
  bucket: Bucket;
  busyId: string | null;
  onToggle: (t: MyTaskRow) => void;
}) {
  const headerTone =
    bucket.tone === "danger"
      ? "text-rose-700"
      : bucket.tone === "warn"
        ? "text-amber-800"
        : "text-gray-500";
  return (
    <section className="mt-5 px-5">
      <h2
        className={cn(
          "mb-2 text-xs font-semibold uppercase tracking-wide",
          headerTone,
        )}
      >
        {bucket.label} · {bucket.items.length}
      </h2>
      <ul className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        {bucket.items.map((t, i) => (
          <TaskItem
            key={t.id}
            task={t}
            busy={busyId === t.id}
            onToggle={onToggle}
            borderTop={i !== 0}
            urgentTone={bucket.tone}
          />
        ))}
      </ul>
    </section>
  );
}

function TaskItem({
  task,
  busy,
  onToggle,
  borderTop,
  urgentTone,
}: {
  task: MyTaskRow;
  busy: boolean;
  onToggle: (t: MyTaskRow) => void;
  borderTop: boolean;
  urgentTone?: "danger" | "warn" | "neutral";
}) {
  const isDone = task.status === "done";
  const due = task.dueDate ? formatDueDate(new Date(task.dueDate)) : null;
  const dueLine = due && task.dueTime ? `${due.text} · ${task.dueTime}` : due?.text;

  return (
    <li
      className={cn(
        "flex items-start gap-3 px-4 py-3",
        borderTop && "border-t border-gray-100",
        isDone && "bg-gray-50/50",
      )}
    >
      <button
        type="button"
        aria-label={isDone ? "Mark as todo" : "Mark as done"}
        onClick={(e) => {
          e.preventDefault();
          onToggle(task);
        }}
        disabled={busy}
        className="mt-0.5 shrink-0 text-gray-400 hover:text-[#2E7D45] disabled:opacity-50"
      >
        {isDone ? (
          <CheckCircle2 className="h-5 w-5 text-[#2E7D45]" />
        ) : (
          <Circle className="h-5 w-5" />
        )}
      </button>
      <Link
        href={`/targets/${task.targetId}`}
        className="min-w-0 flex-1"
      >
        <p
          className={cn(
            "text-sm font-medium leading-snug",
            isDone ? "text-gray-500 line-through" : "text-gray-900",
          )}
        >
          {task.title}
        </p>
        <p className="mt-0.5 truncate text-xs text-gray-500">
          in {task.targetTitle}
          {task.teamName ? (
            <>
              {" · "}
              <span className="text-gray-600">{task.teamName}</span>
            </>
          ) : null}
        </p>
        {dueLine ? (
          <p
            className={cn(
              "mt-1 inline-flex items-center gap-1 text-xs",
              urgentTone === "danger"
                ? "text-rose-600"
                : urgentTone === "warn"
                  ? "text-amber-700"
                  : "text-gray-500",
            )}
          >
            <Clock className="h-3 w-3" aria-hidden />
            {dueLine}
          </p>
        ) : null}
      </Link>
    </li>
  );
}
