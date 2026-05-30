"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Avatar } from "@/components/ui/avatar";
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
// Required: title. Everything else is optional — assignee picker is
// multi-select (toggle each workspace member); empty set means
// unassigned. dueDate + dueTime are independent fields (a task can
// have a due *day* without a specific time, or vice versa, or
// neither). Goes through dispatchMutation so it queues correctly
// when offline.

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
  // Default to "creator is assigned". Most tasks are self-assigned at
  // create time; multi-assignee lives behind the picker for the cases
  // that need it.
  const [assigneeUserIds, setAssigneeUserIds] = useState<Set<string>>(
    () => new Set([currentUserId]),
  );
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function reset() {
    setTitle("");
    setNotes("");
    setAssigneeUserIds(new Set([currentUserId]));
    setDueDate("");
    setDueTime("");
    setSaving(false);
    setErrors({});
  }

  function toggleAssignee(userId: string) {
    setAssigneeUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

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
          assigneeUserIds: Array.from(assigneeUserIds),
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
            Assigned to{" "}
            <span className="text-gray-400">
              ({assigneeUserIds.size === 0
                ? "none"
                : `${assigneeUserIds.size} ${assigneeUserIds.size === 1 ? "person" : "people"}`})
            </span>
          </p>
          <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto rounded-md border border-gray-200 bg-white p-1">
            {members.map((m) => {
              const picked = assigneeUserIds.has(m.userId);
              const isMe = m.userId === currentUserId;
              return (
                <li key={m.userId}>
                  <button
                    type="button"
                    onClick={() => toggleAssignee(m.userId)}
                    disabled={saving}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-gray-50",
                      picked && "bg-[#2E7D45]/5",
                    )}
                  >
                    <Avatar name={m.name} size="sm" />
                    <span className="flex-1 text-gray-900">
                      {firstName(m.name)}
                      {isMe ? (
                        <span className="ml-1 text-xs text-gray-500">
                          (you)
                        </span>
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

