"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { dispatchMutation } from "@/lib/offline/drain";
import type { ClientTask } from "./types";

// "Edit details" sheet for an existing task. Lets the assignee or any
// workspace member adjust title / notes / dueDate / dueTime after
// creation — the existing kebab items cover status / reassign / delete,
// so this fills the remaining gap.
//
// Patch semantics: every field is optional and we only send what
// actually changed (compared to the prop). For nullable fields the
// distinction matters — sending `null` clears the value server-side,
// sending `undefined` leaves it untouched. The Zod schema on the
// server enforces that.

function isoToDateInputValue(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toISOString().slice(0, 10);
}

export function EditTaskSheet({
  open,
  onClose,
  task,
  currentUserId,
  workspaceId,
}: {
  open: boolean;
  onClose: () => void;
  task: ClientTask;
  currentUserId: string;
  workspaceId: string;
}) {
  const router = useRouter();

  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? "");
  const [dueDate, setDueDate] = useState(isoToDateInputValue(task.dueDate));
  const [dueTime, setDueTime] = useState(task.dueTime ?? "");

  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function reset() {
    setTitle(task.title);
    setNotes(task.notes ?? "");
    setDueDate(isoToDateInputValue(task.dueDate));
    setDueTime(task.dueTime ?? "");
    setSaving(false);
    setErrors({});
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedNotes = notes.trim();

    const nextErrors: Record<string, string> = {};
    if (trimmedTitle.length === 0) nextErrors.title = "Title is required.";
    if (!dueDate && dueTime) {
      nextErrors.dueDate = "Pick a date for that time too.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    // Build a minimal patch — only include fields that actually moved.
    // The server treats `undefined` as "no change" and `null` as
    // "explicitly clear", so for nullable fields we send `null` when
    // the user emptied them.
    const args: Record<string, unknown> = { id: task.id };

    if (trimmedTitle !== task.title) args.title = trimmedTitle;

    const nextNotes = trimmedNotes.length === 0 ? null : trimmedNotes;
    if (nextNotes !== (task.notes ?? null)) args.notes = nextNotes;

    const currentDateInput = isoToDateInputValue(task.dueDate);
    if (dueDate !== currentDateInput) {
      args.dueDate = dueDate.length === 0 ? null : dueDate;
    }

    const currentTime = task.dueTime ?? "";
    if (dueTime !== currentTime) {
      args.dueTime = dueTime.length === 0 ? null : dueTime;
    }

    // Nothing changed besides the id — close without firing anything.
    if (Object.keys(args).length === 1) {
      onClose();
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const res = await dispatchMutation({
        action: "updateTask",
        args,
        userId: currentUserId,
        workspaceId,
        targetId: task.targetId,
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
      title="Edit task"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="edit-task-title"
            className="text-xs font-medium uppercase tracking-wide text-gray-500"
          >
            Title
          </label>
          <Input
            id="edit-task-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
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

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="edit-task-date"
              className="text-xs font-medium uppercase tracking-wide text-gray-500"
            >
              Due date
            </label>
            <Input
              id="edit-task-date"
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
              htmlFor="edit-task-time"
              className="text-xs font-medium uppercase tracking-wide text-gray-500"
            >
              Time <span className="text-gray-400">(optional)</span>
            </label>
            <Input
              id="edit-task-time"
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
            htmlFor="edit-task-notes"
            className="text-xs font-medium uppercase tracking-wide text-gray-500"
          >
            Notes <span className="text-gray-400">(optional)</span>
          </label>
          <Textarea
            id="edit-task-notes"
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
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
