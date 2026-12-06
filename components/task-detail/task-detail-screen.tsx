"use client";

import { BlockedReasonSheet } from "@/components/tasks/blocked-reason-sheet";
import {
  canChangeTaskStatus,
  TASK_STATUS_FORBIDDEN_MESSAGE,
} from "@/lib/tasks/permissions";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Circle,
  Clock,
  MoreVertical,
  Users,
} from "lucide-react";
import type { TaskActivityAction } from "@prisma/client";

import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { firstName, formatActivityTime, formatDueDate } from "@/lib/date";
import { dispatchMutation } from "@/lib/offline/drain";
import { useLocalTask } from "@/lib/local/hooks";
import type { LocalTask } from "@/lib/local/types";
import {
  TASK_STATUSES,
  type TaskStatusValue,
} from "@/lib/zod-schemas";
import type { ClientMember } from "@/components/current-plan/types";
import { EditTaskSheet } from "@/components/target-detail/edit-task-sheet";

// Dedicated task detail screen.
//
// Reached from a row tap in /my-tasks (and, later, from anywhere a
// task is mentioned). Replaces the previous behavior where tapping a
// my-tasks row navigated to the parent target page — that surfaced
// the wrong information for the "I want to do this task" use case.
//
// Key UX choices:
//   * Status change requires a deliberate tap (status pill → picker).
//     No quick-toggle circle here, and we killed the my-tasks quick-
//     toggle in the same PR; the only way to mark a task done is via
//     this page or via the target-detail task row kebab.
//   * Assignees are first-class — full list with avatars, plus an
//     "Edit" affordance opening a multi-select picker.
//   * Title / notes / due edits live behind the kebab → Edit, reusing
//     the existing EditTaskSheet so we don't duplicate form code.

const STATUS_LABEL: Record<TaskStatusValue, string> = {
  todo: "Todo",
  in_progress: "In progress",
  done: "Done",
  blocked: "Blocked",
};

const STATUS_TONE: Record<
  TaskStatusValue,
  { dot: string; chip: string; text: string }
> = {
  todo: {
    dot: "bg-gray-300",
    chip: "bg-gray-100",
    text: "text-gray-700",
  },
  in_progress: {
    dot: "bg-sky-500",
    chip: "bg-sky-50",
    text: "text-sky-700",
  },
  done: {
    dot: "bg-[#2E7D45]",
    chip: "bg-[#2E7D45]/10",
    text: "text-[#2E7D45]",
  },
  blocked: {
    dot: "bg-amber-500",
    chip: "bg-amber-50",
    text: "text-amber-800",
  },
};

export type TaskDetailActivityRow = {
  id: string;
  action: TaskActivityAction;
  userId: string | null;
  userName: string | null;
  createdAt: string;
  payload: Record<string, unknown> | null;
};

export function TaskDetailScreen({
  initialTask,
  parentTarget,
  members,
  activity,
  currentUserId,
  workspaceId,
  canManageAllTasks = false,
}: {
  initialTask: LocalTask;
  parentTarget: {
    id: string;
    title: string;
    teamName: string | null;
  };
  members: ClientMember[];
  activity: TaskDetailActivityRow[];
  currentUserId: string;
  workspaceId: string;
  canManageAllTasks?: boolean;
}) {
  const router = useRouter();
  // L3 subscription: any predicted-apply or hydration that touches
  // this task id re-renders here without waiting for a server round-trip.
  const task = useLocalTask(initialTask.id, initialTask);

  const [menuOpen, setMenuOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [assigneesOpen, setAssigneesOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const canSetStatus = canChangeTaskStatus({
    userId: currentUserId,
    assigneeUserIds: task.assignees.map((a) => a.userId),
    createdBy: task.createdBy,
    canManageAll: canManageAllTasks,
  });

  async function runMutation(
    action: "updateTaskStatus" | "setTaskAssignees" | "deleteTask",
    args: Record<string, unknown>,
    after?: () => void,
  ) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await dispatchMutation({
        action,
        args,
        userId: currentUserId,
        workspaceId,
        targetId: task.targetId,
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
      after?.();
      router.refresh();
    } catch (_err) {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  function onPickStatus(next: TaskStatusValue) {
    setStatusOpen(false);
    if (next === "blocked") {
      setBlockedOpen(true);
      return;
    }
    if (next === task.status) return;
    void runMutation("updateTaskStatus", { id: task.id, status: next });
  }

  function onSaveBlocked(reason: string) {
    setBlockedOpen(false);
    void runMutation("updateTaskStatus", { id: task.id, status: "blocked", blockedReason: reason });
  }

  function onSaveAssignees(next: string[]) {
    setAssigneesOpen(false);
    const current = task.assignees.map((a) => a.userId).sort();
    const desired = [...next].sort();
    const same =
      current.length === desired.length &&
      current.every((id, i) => id === desired[i]);
    if (same) return;
    void runMutation("setTaskAssignees", {
      id: task.id,
      assigneeUserIds: next,
    });
  }

  function onConfirmDelete() {
    setDeleteOpen(false);
    void runMutation("deleteTask", { id: task.id }, () => {
      // Hop back to the parent target detail since that's the most
      // useful place to land after the task disappears.
      router.replace(`/targets/${task.targetId}`);
    });
  }

  const tone = STATUS_TONE[task.status];
  const due = task.dueDate ? formatDueDate(new Date(task.dueDate)) : null;

  return (
    <main
      id="main"
      tabIndex={-1}
      className="flex min-h-screen flex-col bg-gray-50"
    >
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-100 bg-gray-50/95 px-3 py-3 backdrop-blur">
        {/* Back goes to /my-tasks because that's the dominant entry
            point. Users coming from the target-detail task list can
            still tap the parent-target chip below. */}
        <Link
          href="/my-tasks"
          aria-label="Back to My tasks"
          className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="truncate px-2 text-sm font-medium text-gray-700">
          Task
        </h1>
        <button
          type="button"
          aria-label="Task options"
          onClick={() => setMenuOpen(true)}
          className="grid h-10 w-10 place-items-center rounded-full text-gray-500 hover:bg-gray-100"
        >
          <MoreVertical className="h-5 w-5" />
        </button>
      </header>

      <section className="px-5 pt-5">
        <h2
          className={cn(
            "text-[22px] font-semibold leading-tight tracking-tight",
            task.status === "done"
              ? "text-gray-500 line-through"
              : "text-gray-900",
          )}
        >
          {task.title}
        </h2>

        {/* Status pill — tap to change. Big enough to be deliberate
            (no mis-tap risk like the my-tasks quick toggle had). */}
        <button
          type="button"
          onClick={() => setStatusOpen(true)}
          disabled={busy || !canSetStatus}
          title={canSetStatus ? undefined : TASK_STATUS_FORBIDDEN_MESSAGE}
          className={cn(
            "mt-3 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition-colors hover:opacity-80 disabled:opacity-50",
            tone.chip,
            tone.text,
          )}
        >
          <span className={cn("h-2 w-2 rounded-full", tone.dot)} />
          {STATUS_LABEL[task.status]}
          <span className="text-[10px] opacity-60">Tap to change</span>
        </button>
        {task.status === "blocked" && task.blockedReason ? (
          <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Blocked: {task.blockedReason}
          </p>
        ) : null}

        {/* In-target / team breadcrumb. Subtle, tappable to the
            parent target for full cadence + sibling-tasks context. */}
        <Link
          href={`/targets/${parentTarget.id}`}
          className="mt-4 flex items-center gap-2 text-xs text-gray-500 hover:text-gray-700"
        >
          <span className="text-gray-400">in</span>
          <span className="truncate font-medium text-gray-700">
            {parentTarget.title}
          </span>
          {parentTarget.teamName ? (
            <>
              <span className="text-gray-300">·</span>
              <span className="truncate">{parentTarget.teamName}</span>
            </>
          ) : null}
        </Link>
      </section>

      {/* Due */}
      <section className="mt-5 px-5">
        <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
          Due
        </h3>
        {due ? (
          <div
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm",
              due.tone === "danger"
                ? "text-rose-700"
                : due.tone === "warn"
                  ? "text-amber-800"
                  : "text-gray-800",
            )}
          >
            <CalendarClock className="h-4 w-4 text-gray-500" aria-hidden />
            {due.text}
            {task.dueTime ? (
              <>
                <span className="text-gray-300">·</span>
                <Clock className="h-3.5 w-3.5 text-gray-500" aria-hidden />
                {task.dueTime}
              </>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-gray-400">No due date</p>
        )}
      </section>

      {/* Notes */}
      <section className="mt-5 px-5">
        <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
          Notes
        </h3>
        {task.notes && task.notes.trim().length > 0 ? (
          <p className="whitespace-pre-wrap rounded-lg border border-gray-200 bg-white p-3 text-sm leading-relaxed text-gray-800">
            {task.notes}
          </p>
        ) : (
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="text-sm text-gray-400 underline-offset-2 hover:text-gray-600 hover:underline"
          >
            Add notes…
          </button>
        )}
      </section>

      {/* Assignees */}
      <section className="mt-5 px-5">
        <div className="mb-1.5 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            Assignees
            <span className="ml-1 text-gray-400">
              ({task.assignees.length})
            </span>
          </h3>
          <button
            type="button"
            onClick={() => setAssigneesOpen(true)}
            className="text-xs font-medium text-[#2E7D45] hover:underline"
          >
            Edit
          </button>
        </div>
        {task.assignees.length === 0 ? (
          <p className="text-sm text-gray-400">Unassigned</p>
        ) : (
          <ul className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            {task.assignees.map((a, i) => {
              const isMe = a.userId === currentUserId;
              return (
                <li
                  key={a.userId}
                  className={cn(
                    "flex items-center gap-3 px-3 py-2.5",
                    i !== 0 && "border-t border-gray-100",
                  )}
                >
                  <Avatar name={a.name} size="sm" />
                  <span className="flex-1 text-sm text-gray-900">
                    {a.name}
                    {isMe ? (
                      <span className="ml-1 text-xs text-gray-500">(you)</span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Activity */}
      {activity.length > 0 ? (
        <section className="mt-5 px-5 pb-10">
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Activity
          </h3>
          <ul className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            {activity.map((row, i) => (
              <li
                key={row.id}
                className={cn(
                  "flex items-start gap-3 px-3 py-2.5",
                  i !== 0 && "border-t border-gray-100",
                )}
              >
                <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gray-100 text-gray-500">
                  {iconForAction(row.action)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-gray-800">
                    <span className="font-medium">
                      {row.userName ?? "Someone"}
                    </span>{" "}
                    {describeTaskActivity(row)}
                  </p>
                  <p suppressHydrationWarning className="mt-0.5 text-xs text-gray-500">
                    {formatActivityTime(new Date(row.createdAt))}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Kebab menu */}
      <Sheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="Task options"
      >
        <ul className="space-y-1">
          <li>
            <SheetItem
              onClick={() => {
                setMenuOpen(false);
                setEditOpen(true);
              }}
            >
              Edit details
            </SheetItem>
          </li>
          <li>
            <SheetItem
              onClick={() => {
                setMenuOpen(false);
                setAssigneesOpen(true);
              }}
            >
              Assignees
            </SheetItem>
          </li>
          {canSetStatus ? (
            <li>
              <SheetItem
                onClick={() => {
                  setMenuOpen(false);
                  setStatusOpen(true);
                }}
              >
                Set status
              </SheetItem>
            </li>
          ) : null}
          <li>
            <SheetItem
              destructive
              onClick={() => {
                setMenuOpen(false);
                setDeleteOpen(true);
              }}
            >
              Delete task
            </SheetItem>
          </li>
        </ul>
      </Sheet>

      <BlockedReasonSheet
        open={blockedOpen}
        initial={task.blockedReason}
        onCancel={() => setBlockedOpen(false)}
        onSave={onSaveBlocked}
      />

      {/* Status picker */}
      <Sheet
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        title="Set status"
      >
        <ul className="space-y-1">
          {TASK_STATUSES.map((s) => (
            <li key={s}>
              <SheetItem
                selected={s === task.status}
                onClick={() => onPickStatus(s)}
              >
                {STATUS_LABEL[s]}
              </SheetItem>
            </li>
          ))}
        </ul>
      </Sheet>

      {/* Assignees picker (multi-select) */}
      <Sheet
        open={assigneesOpen}
        onClose={() => setAssigneesOpen(false)}
        title="Assignees"
      >
        <AssigneesPicker
          members={members}
          currentUserId={currentUserId}
          initialSelected={task.assignees.map((a) => a.userId)}
          onCancel={() => setAssigneesOpen(false)}
          onSave={onSaveAssignees}
        />
      </Sheet>

      {/* Edit details (reuses target-detail's sheet) */}
      <EditTaskSheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        task={task}
        currentUserId={currentUserId}
        workspaceId={workspaceId}
      />

      {/* Delete confirm */}
      <Sheet
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete task?"
      >
        <p className="text-sm text-gray-600">
          This removes the task and its activity. The parent target stays.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={() => setDeleteOpen(false)}
          >
            Cancel
          </Button>
          <button
            type="button"
            onClick={onConfirmDelete}
            className="flex h-11 flex-1 items-center justify-center rounded-md bg-rose-600 text-sm font-medium text-white hover:bg-rose-700"
          >
            Delete
          </button>
        </div>
      </Sheet>
    </main>
  );
}

function iconForAction(action: TaskActivityAction) {
  switch (action) {
    case "status_changed":
      return <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />;
    case "assigned":
      return <Users className="h-3.5 w-3.5" aria-hidden />;
    case "created":
    case "updated":
    case "note_added":
    default:
      return <Circle className="h-3.5 w-3.5" aria-hidden />;
  }
}

// Inline activity describer — task payloads differ slightly from
// target payloads (assigned carries {added, removed} arrays, not the
// singular {to, toName}), so we don't reuse lib/activity/describe.ts.
function describeTaskActivity(row: TaskDetailActivityRow): string {
  const p = row.payload;
  switch (row.action) {
    case "created":
      return "created the task";
    case "status_changed": {
      const to =
        p && typeof p.to === "string"
          ? (p.to as TaskStatusValue)
          : null;
      if (to && STATUS_LABEL[to]) {
        return `changed status to ${STATUS_LABEL[to]}`;
      }
      return "changed status";
    }
    case "assigned": {
      const added =
        p && Array.isArray(p.added) ? (p.added as Array<{ name?: string }>) : [];
      const removed =
        p && Array.isArray(p.removed)
          ? (p.removed as Array<{ name?: string }>)
          : [];
      const addedNames = added.map((a) => firstName(a.name ?? "")).filter(Boolean);
      const removedNames = removed
        .map((a) => firstName(a.name ?? ""))
        .filter(Boolean);
      const parts: string[] = [];
      if (addedNames.length > 0) parts.push(`assigned ${addedNames.join(", ")}`);
      if (removedNames.length > 0)
        parts.push(`unassigned ${removedNames.join(", ")}`);
      if (parts.length > 0) return parts.join(" · ");
      return "updated assignees";
    }
    case "note_added":
      return "added notes";
    case "updated":
      return "edited the task";
    default:
      return "made a change";
  }
}

function SheetItem({
  children,
  onClick,
  destructive,
  selected,
}: {
  children: React.ReactNode;
  onClick: () => void;
  destructive?: boolean;
  selected?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center justify-between rounded-lg px-3 py-3 text-left text-sm font-medium hover:bg-gray-50",
        destructive
          ? "text-rose-700"
          : selected
            ? "text-[#2E7D45]"
            : "text-gray-800",
      )}
    >
      <span>{children}</span>
      {selected ? <span className="text-xs">✓</span> : null}
    </button>
  );
}

// Local copy of the multi-select picker (task-row.tsx has the same
// shape). Extracting into a shared file is a future cleanup — for now
// duplicating the ~50 LOC keeps this PR focused.
function AssigneesPicker({
  members,
  currentUserId,
  initialSelected,
  onCancel,
  onSave,
}: {
  members: ClientMember[];
  currentUserId: string;
  initialSelected: string[];
  onCancel: () => void;
  onSave: (next: string[]) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(initialSelected),
  );

  function toggle(userId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  const sortedMembers = useMemo(
    () =>
      [...members].sort((a, b) => {
        // Put currently-selected members on top so the user sees what's
        // already assigned before scrolling through the rest.
        const aPicked = selected.has(a.userId) ? 0 : 1;
        const bPicked = selected.has(b.userId) ? 0 : 1;
        if (aPicked !== bPicked) return aPicked - bPicked;
        return a.name.localeCompare(b.name);
      }),
    // selected intentionally NOT a dep — sort only on initial open so
    // rows don't jump around as the user toggles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [members],
  );

  return (
    <div className="space-y-3">
      <ul className="max-h-72 space-y-1 overflow-y-auto">
        {sortedMembers.map((m) => {
          const isMe = m.userId === currentUserId;
          const picked = selected.has(m.userId);
          return (
            <li key={m.userId}>
              <button
                type="button"
                onClick={() => toggle(m.userId)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-gray-50",
                  picked && "bg-[#2E7D45]/5",
                )}
              >
                <Avatar name={m.name} size="sm" />
                <span className="flex-1 text-sm text-gray-900">
                  {m.name}
                  {isMe ? (
                    <span className="ml-1 text-xs text-gray-500">(you)</span>
                  ) : null}
                </span>
                <span
                  className={cn(
                    "grid h-5 w-5 place-items-center rounded border",
                    picked
                      ? "border-[#2E7D45] bg-[#2E7D45] text-white"
                      : "border-gray-300 bg-white",
                  )}
                >
                  {picked ? <span className="text-xs">✓</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex gap-2 pt-1">
        <Button
          type="button"
          variant="secondary"
          className="flex-1"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="button"
          className="flex-1"
          onClick={() => onSave(Array.from(selected))}
        >
          Save
        </Button>
      </div>
    </div>
  );
}
