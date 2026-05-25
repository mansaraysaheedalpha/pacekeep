"use client";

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
}: {
  task: ClientTask;
  members: ClientMember[];
  currentUserId: string;
  workspaceId: string;
  readOnly?: boolean;
}) {
  const router = useRouter();
  // L3: subscribe to per-task changes so a mutation on this specific
  // row repaints without waiting for the parent list to re-derive.
  // The seed feeds first paint; subsequent reads come from IndexedDB.
  const task = useLocalTask(seed.id, seed);
  const [menuOpen, setMenuOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function runMutation(
    action:
      | "updateTaskStatus"
      | "assignTask"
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
    if (readOnly) return;
    void runMutation("updateTaskStatus", {
      id: task.id,
      status: nextOnQuickToggle(task.status),
    });
  }

  function onPickStatus(next: TaskStatusValue) {
    setStatusOpen(false);
    if (next === task.status) return;
    void runMutation("updateTaskStatus", { id: task.id, status: next });
  }

  function onPickAssignee(userId: string | null) {
    setReassignOpen(false);
    if (userId === task.assigneeUserId) return;
    void runMutation("assignTask", {
      id: task.id,
      assigneeUserId: userId,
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
          disabled={readOnly || busy}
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
            {task.assigneeName ? (
              <span className="inline-flex items-center gap-1.5 text-gray-600">
                <Avatar name={task.assigneeName} size="sm" />
                {firstName(task.assigneeName)}
                {task.assigneeUserId === currentUserId ? (
                  <span className="text-gray-400">(you)</span>
                ) : null}
              </span>
            ) : (
              <span className="text-gray-400">Unassigned</span>
            )}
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

      {/* Reassign sheet */}
      <Sheet
        open={reassignOpen}
        onClose={() => setReassignOpen(false)}
        title="Reassign"
      >
        <ul className="space-y-1">
          <li>
            <SheetItem
              selected={task.assigneeUserId === null}
              onClick={() => onPickAssignee(null)}
            >
              Unassigned
            </SheetItem>
          </li>
          {members.map((m) => (
            <li key={m.userId}>
              <SheetItem
                selected={task.assigneeUserId === m.userId}
                onClick={() => onPickAssignee(m.userId)}
              >
                {m.name}
                {m.userId === currentUserId ? (
                  <span className="text-xs text-gray-500"> (you)</span>
                ) : null}
              </SheetItem>
            </li>
          ))}
        </ul>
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
