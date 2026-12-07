"use client";

import { BlockedReasonSheet } from "@/components/tasks/blocked-reason-sheet";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Circle, Clock, MoreVertical } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { firstName, formatDueDate } from "@/lib/date";
import { dispatchMutation } from "@/lib/offline/drain";
import { useLocalTask } from "@/lib/local/hooks";
import {
  TASK_STATUSES,
  type TaskStatusValue,
} from "@/lib/zod-schemas";
import type { ClientMember } from "@/components/current-plan/types";
import type { ClientTask } from "./types";
import { EditTaskSheet } from "./edit-task-sheet";
import {
  canChangeTaskStatus,
  TASK_STATUS_FORBIDDEN_MESSAGE,
} from "@/lib/tasks/permissions";

// Single row in the Tasks list under a target. Inline affordances:
//   • Tap the leading circle to cycle the obvious "done" toggle:
//     todo → done, done → todo. Status picker behind the kebab covers
//     the other two states.
//   • Kebab opens a sheet with Reassign / Set status / Delete.
//
// The whole row tap could open a per-task detail page in a future
// chunk; for now the row IS the detail.

const STATUS_LABEL: Record<TaskStatusValue, string> = {
  todo: "Todo",
  in_progress: "In progress",
  done: "Done",
  blocked: "Blocked",
};

function nextOnQuickToggle(s: TaskStatusValue): TaskStatusValue {
  return s === "done" ? "todo" : "done";
}

function formatDueLine(task: ClientTask): {
  text: string;
  tone: "neutral" | "warn" | "danger";
} | null {
  if (!task.dueDate) return null;
  const rel = formatDueDate(new Date(task.dueDate));
  if (!task.dueTime) return rel;
  return { text: `${rel.text} · ${task.dueTime}`, tone: rel.tone };
}

export function TaskRow({
  task: seed,
  members,
  currentUserId,
  workspaceId,
  readOnly,
  canManageAllTasks = false,
}: {
  task: ClientTask;
  members: ClientMember[];
  currentUserId: string;
  workspaceId: string;
  readOnly?: boolean;
  canManageAllTasks?: boolean;
}) {
  const router = useRouter();
  // L3: subscribe to per-task changes so a mutation on this specific
  // row repaints without waiting for the parent list to re-derive.
  // The seed feeds first paint; subsequent reads come from IndexedDB.
  const task = useLocalTask(seed.id, seed);
  const [menuOpen, setMenuOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const canSetStatus = canChangeTaskStatus({
    userId: currentUserId,
    assigneeUserIds: task.assignees.map((a) => a.userId),
    createdBy: task.createdBy,
    canManageAll: canManageAllTasks,
  });

  async function runMutation(
    action:
      | "updateTaskStatus"
      | "setTaskAssignees"
      | "deleteTask",
    args: Record<string, unknown>,
  ) {
    if (busy || readOnly) return;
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
      router.refresh();
    } catch (_err) {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  function onQuickToggle() {
    if (readOnly || !canSetStatus) return;
    void runMutation("updateTaskStatus", {
      id: task.id,
      status: nextOnQuickToggle(task.status),
    });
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

  // Save the multi-assignee selection. The picker tracks the desired
  // set in local state; here we commit it. No-op if nothing changed.
  function onSaveAssignees(next: string[]) {
    setReassignOpen(false);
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
    void runMutation("deleteTask", { id: task.id });
  }

  const due = formatDueLine(task);
  const isDone = task.status === "done";

  return (
    <li className="relative">
      <div
        className={cn(
          "flex items-start gap-3 px-4 py-3",
          isDone && "bg-gray-50/50",
        )}
      >
        <button
          type="button"
          onClick={onQuickToggle}
          disabled={readOnly || busy || !canSetStatus}
          title={canSetStatus ? undefined : TASK_STATUS_FORBIDDEN_MESSAGE}
          aria-label={isDone ? "Mark as todo" : "Mark as done"}
          className="mt-0.5 shrink-0 text-gray-400 hover:text-[#2E7D45] disabled:opacity-50"
        >
          {isDone ? (
            <CheckCircle2 className="h-5 w-5 text-[#2E7D45]" />
          ) : (
            <Circle className="h-5 w-5" />
          )}
        </button>

        <div className="min-w-0 flex-1">
          <p
            className={cn(
              "text-sm font-medium leading-snug",
              isDone ? "text-gray-500 line-through" : "text-gray-900",
            )}
          >
            {task.title}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <AssigneesChip
              assignees={task.assignees}
              currentUserId={currentUserId}
            />
            {due ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1",
                  due.tone === "danger"
                    ? "text-rose-600"
                    : due.tone === "warn"
                      ? "text-amber-700"
                      : "text-gray-500",
                )}
              >
                <Clock className="h-3 w-3" aria-hidden />
                {due.text}
              </span>
            ) : null}
            {task.status !== "todo" && task.status !== "done" ? (
              <span
                className={cn(
                  "inline-flex items-center rounded-full px-1.5 py-0.5 font-medium",
                  task.status === "in_progress"
                    ? "bg-sky-50 text-sky-700"
                    : "bg-amber-50 text-amber-800",
                )}
              >
                {STATUS_LABEL[task.status]}
              </span>
            ) : null}
          </div>
          {task.status === "blocked" && task.blockedReason ? (
            <p className="mt-1 text-xs text-amber-800">Blocked: {task.blockedReason}</p>
          ) : null}
        </div>

        {readOnly ? null : (
          <button
            type="button"
            aria-label="Task options"
            onClick={() => setMenuOpen(true)}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-gray-500 hover:bg-gray-100"
          >
            <MoreVertical className="h-4 w-4" />
          </button>
        )}
      </div>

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
              onClick={() => {
                setMenuOpen(false);
                setReassignOpen(true);
              }}
            >
              Reassign
            </SheetItem>
          </li>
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

      {/* Assignees sheet (multi-select). Local picker state lives in
          AssigneesPicker; we only learn the chosen set on Save. */}
      <Sheet
        open={reassignOpen}
        onClose={() => setReassignOpen(false)}
        title="Assignees"
      >
        <AssigneesPicker
          members={members}
          currentUserId={currentUserId}
          initialSelected={task.assignees.map((a) => a.userId)}
          onCancel={() => setReassignOpen(false)}
          onSave={onSaveAssignees}
        />
      </Sheet>

      {/* Edit details */}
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
          This removes the task and its activity. The parent project stays.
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
    </li>
  );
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

// Stacked-avatar summary for the task row metadata line. Shows up to
// 3 avatars overlapping; anything beyond that collapses into a "+N"
// chip. Empty assignees renders the "Unassigned" hint instead.
function AssigneesChip({
  assignees,
  currentUserId,
}: {
  assignees: { userId: string; name: string }[];
  currentUserId: string;
}) {
  if (assignees.length === 0) {
    return <span className="text-gray-400">Unassigned</span>;
  }
  const VISIBLE = 3;
  const shown = assignees.slice(0, VISIBLE);
  const overflow = assignees.length - shown.length;
  const labelOf = (a: { userId: string; name: string }) =>
    a.userId === currentUserId ? `${firstName(a.name)} (you)` : firstName(a.name);
  // Single assignee: keep the inline name. Multiple: stack avatars
  // plus a count summary so the row stays compact.
  if (assignees.length === 1 && shown[0]) {
    const a = shown[0];
    return (
      <span className="inline-flex items-center gap-1.5 text-gray-600">
        <Avatar name={a.name} size="sm" />
        {labelOf(a)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-gray-600">
      <span className="flex -space-x-2">
        {shown.map((a) => (
          <span
            key={a.userId}
            className="rounded-full ring-2 ring-white"
            title={a.name}
          >
            <Avatar name={a.name} size="sm" />
          </span>
        ))}
        {overflow > 0 ? (
          <span className="grid h-6 w-6 place-items-center rounded-full bg-gray-200 text-[10px] font-medium text-gray-700 ring-2 ring-white">
            +{overflow}
          </span>
        ) : null}
      </span>
      <span>
        {assignees.length} assigned
      </span>
    </span>
  );
}

// Multi-select assignee picker. Self-contained sheet body — owns the
// candidate selection in local state until the user confirms with
// Save. Each member row toggles in/out; Save calls the onSave with
// the full desired userId set (in display order).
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

  return (
    <div className="space-y-3">
      <ul className="max-h-72 space-y-1 overflow-y-auto">
        {members.map((m) => {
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
