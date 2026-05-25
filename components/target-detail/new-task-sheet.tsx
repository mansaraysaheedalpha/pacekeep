"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { firstName } from "@/lib/date";
import { dispatchMutation } from "@/lib/offline/drain";
import type { ClientMember } from "@/components/current-plan/types";

// "+ New task" sheet for the target detail screen.
//
// Required: title. Everything else is optional — assignee picker
// surfaces every workspace member plus "Unassigned"; dueDate +
// dueTime are independent fields (a task can have a due *day* without
// a specific time, or vice versa, or neither).
//
// Goes through dispatchMutation so it queues correctly when offline.

export function NewTaskSheet({
  open,
  onClose,
  targetId,
  workspaceId,
  currentUserId,
  members,
}: {
  open: boolean;
  onClose: () => void;
  targetId: string;
  workspaceId: string;
  currentUserId: string;
  members: ClientMember[];
}) {
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [assigneeUserId, setAssigneeUserId] = useState<string | null>(
    currentUserId,
  );
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [assigneeOpen, setAssigneeOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function reset() {
    setTitle("");
    setNotes("");
    setAssigneeUserId(currentUserId);
    setDueDate("");
    setDueTime("");
    setAssigneeOpen(false);
    setSaving(false);
    setErrors({});
  }

  const assigneeName =
    assigneeUserId === null
      ? null
      : members.find((m) => m.userId === assigneeUserId)?.name ?? null;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = title.trim();
    const nextErrors: Record<string, string> = {};
    if (trimmed.length === 0) nextErrors.title = "Title is required.";
    // Empty dueTime without dueDate is fine; a time alone without a
    // date isn't useful UX. Surface a hint rather than reject.
    if (!dueDate && dueTime) {
      nextErrors.dueDate = "Pick a date for that time too.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const res = await dispatchMutation({
        action: "createTask",
        args: {
          targetId,
          title: trimmed,
          notes: notes.trim() ? notes.trim() : undefined,
          assigneeUserId: assigneeUserId ?? undefined,
          dueDate: dueDate ? dueDate : undefined,
          dueTime: dueTime ? dueTime : undefined,
        },
        userId: currentUserId,
        workspaceId,
        targetId,
        planId: null,
      });
      setSaving(false);
      if (res.kind === "conflict") {
        setErrors({ form: res.error });
        return;
      }
      if (res.kind === "queued") {
        showToast({
          kind: "info",
          message: "Saved locally — will sync when you reconnect.",
        });
      }
      reset();
      onClose();
      router.refresh();
    } catch (_err) {
      setSaving(false);
      showNetworkErrorToast();
    }
  }

  return (
    <Sheet
      open={open}
      onClose={() => {
        if (saving) return;
        reset();
        onClose();
      }}
      title="New task"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="task-title"
            className="text-xs font-medium uppercase tracking-wide text-gray-500"
          >
            Title
          </label>
          <Input
            id="task-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Call market chairman"
            autoFocus
            maxLength={200}
            disabled={saving}
            invalid={!!errors.title}
            className="mt-1"
          />
          {errors.title ? (
            <p className="mt-1 text-sm text-rose-600">{errors.title}</p>
          ) : null}
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
            Assigned to
          </p>
          <button
            type="button"
            onClick={() => setAssigneeOpen((v) => !v)}
            disabled={saving}
            className="mt-1 flex h-11 w-full items-center justify-between rounded-md border border-gray-200 bg-white px-3 text-left text-sm hover:bg-gray-50"
          >
            <span className={assigneeName ? "text-gray-900" : "text-gray-500"}>
              {assigneeName
                ? assigneeUserId === currentUserId
                  ? `${firstName(assigneeName)} (you)`
                  : assigneeName
                : "Unassigned"}
            </span>
            <ChevronDown className="h-4 w-4 text-gray-400" />
          </button>
          {assigneeOpen ? (
            <ul className="mt-1 max-h-56 overflow-y-auto rounded-md border border-gray-200 bg-white">
              <li>
                <AssigneeOption
                  selected={assigneeUserId === null}
                  onPick={() => {
                    setAssigneeUserId(null);
                    setAssigneeOpen(false);
                  }}
                >
                  Unassigned
                </AssigneeOption>
              </li>
              {members.map((m) => (
                <li key={m.userId}>
                  <AssigneeOption
                    selected={assigneeUserId === m.userId}
                    onPick={() => {
                      setAssigneeUserId(m.userId);
                      setAssigneeOpen(false);
                    }}
                  >
                    {m.name}
                    {m.userId === currentUserId ? (
                      <span className="text-xs text-gray-500"> (you)</span>
                    ) : null}
                  </AssigneeOption>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="task-date"
              className="text-xs font-medium uppercase tracking-wide text-gray-500"
            >
              Due date
            </label>
            <Input
              id="task-date"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              disabled={saving}
              invalid={!!errors.dueDate}
              className="mt-1"
            />
            {errors.dueDate ? (
              <p className="mt-1 text-xs text-rose-600">{errors.dueDate}</p>
            ) : null}
          </div>
          <div>
            <label
              htmlFor="task-time"
              className="text-xs font-medium uppercase tracking-wide text-gray-500"
            >
              Time <span className="text-gray-400">(optional)</span>
            </label>
            <Input
              id="task-time"
              type="time"
              value={dueTime}
              onChange={(e) => setDueTime(e.target.value)}
              disabled={saving}
              className="mt-1"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="task-notes"
            className="text-xs font-medium uppercase tracking-wide text-gray-500"
          >
            Notes <span className="text-gray-400">(optional)</span>
          </label>
          <Textarea
            id="task-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            maxLength={5000}
            disabled={saving}
            placeholder="Anything useful for whoever picks this up…"
            className="mt-1"
          />
        </div>

        {errors.form ? (
          <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {errors.form}
          </p>
        ) : null}

        <div className="flex gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={() => {
              reset();
              onClose();
            }}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={saving}>
            {saving ? "Adding…" : "Add task"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function AssigneeOption({
  selected,
  onPick,
  children,
}: {
  selected: boolean;
  onPick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      className={cn(
        "flex w-full items-center justify-between border-b border-gray-100 px-3 py-2.5 text-left text-sm last:border-b-0 hover:bg-gray-50",
        selected ? "font-medium text-[#2E7D45]" : "text-gray-800",
      )}
    >
      <span>{children}</span>
      {selected ? <span className="text-xs">✓</span> : null}
    </button>
  );
}
