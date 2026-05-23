"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Calendar, MoreVertical, Trash2 } from "lucide-react";

// Target mutations no longer call server actions directly — every
// mutation routes through dispatchMutation (see below) so it can survive
// offline. The server-action imports are gone with their last call.
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { Textarea } from "@/components/ui/textarea";
import { NotificationBellPresentation } from "@/components/notifications/notification-bell-presentation";
import { targetKeys } from "@/components/current-plan/target-keys";
import {
  type ClientMember,
  type ClientTarget,
} from "@/components/current-plan/types";
import { firstName, formatDueDate } from "@/lib/date";
import type { TargetStatusValue } from "@/lib/zod-schemas";
import { ActivityLog } from "./activity-log";
import { OwnerPicker } from "./owner-picker";
import { StatusPicker } from "./status-picker";
import type { ClientActivityRow } from "./types";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { dispatchMutation } from "@/lib/offline/drain";

function isoDateInput(d: Date | null): string {
  if (!d) return "";
  // YYYY-MM-DD in UTC
  return d.toISOString().slice(0, 10);
}

export function TargetDetailScreen({
  workspaceName,
  initialTarget,
  initialActivity,
  members,
  readOnly = false,
  unreadCount = 0,
  currentUserId,
}: {
  workspaceName: string;
  initialTarget: ClientTarget;
  initialActivity: ClientActivityRow[];
  members: ClientMember[];
  readOnly?: boolean;
  unreadCount?: number;
  // Required for offline-queued mutations so each enqueued row knows
  // which user "owns" it (we never drain another user's queue).
  currentUserId: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [target, setTarget] = useState<ClientTarget>(initialTarget);
  // Activity is read straight from the prop, not held in state. setState(prop)
  // only seeds on first mount, so a useState wrapper would freeze the activity
  // log at whatever was rendered first — every subsequent mutation's
  // router.refresh() would update the prop but the UI would never see it.
  // The activity log doesn't have optimistic updates (every row is
  // server-minted inside the mutation transaction), so reading the prop
  // directly is the correct shape.
  const activity = initialActivity;
  const [statusOpen, setStatusOpen] = useState(false);
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(initialTarget.title);
  const [notesDraft, setNotesDraft] = useState(initialTarget.notes ?? "");
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [dateDraft, setDateDraft] = useState(
    initialTarget.dueDate ? isoDateInput(new Date(initialTarget.dueDate)) : "",
  );
  const [savingTitle, setSavingTitle] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [notesSaving, setNotesSaving] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);
  const [deletePending, startDeleteTransition] = useTransition();

  function patchLocalTarget(patch: Partial<ClientTarget>) {
    setTarget((prev) => {
      const next = { ...prev, ...patch };
      queryClient.setQueryData<ClientTarget[] | undefined>(
        targetKeys.planTargets(prev.planId),
        (cached) =>
          cached ? cached.map((t) => (t.id === prev.id ? next : t)) : cached,
      );
      return next;
    });
  }

  // --- status (offline-capable; routes through the IndexedDB queue)
  //
  // Flow:
  //   onMutate          → optimistic patch (status pill flips instantly)
  //   dispatchMutation  → enqueues in IndexedDB + tries to drain now
  //   - applied         → server confirmed; router.refresh() reconciles
  //   - queued          → offline; the drain controller will retry on
  //                       reconnect. The optimistic UI stands; we toast
  //                       a non-error info so the user knows it's saved
  //                       locally rather than confirmed.
  //   - conflict        → server rejected (target gone, plan archived,
  //                       etc.). Roll back and surface the message.
  const statusMutation = useMutation({
    mutationFn: async (status: TargetStatusValue) => {
      const result = await dispatchMutation({
        action: "updateTargetStatus",
        args: { id: target.id, status },
        userId: currentUserId,
        workspaceId: target.workspaceId,
        targetId: target.id,
        planId: target.planId,
      });
      if (result.kind === "conflict") throw new Error(result.error);
      return result.kind; // "applied" | "queued"
    },
    onMutate: async (status) => {
      const previous = target;
      patchLocalTarget({
        status,
        completedAt:
          status === "done"
            ? previous.completedAt ?? new Date().toISOString()
            : null,
      });
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) patchLocalTarget(ctx.previous);
      showNetworkErrorToast();
    },
    onSuccess: (kind) => {
      if (kind === "queued") {
        showToast({
          kind: "info",
          message: "Saved locally — will sync when you reconnect.",
        });
        // Don't refresh — server state hasn't changed yet. The drain
        // controller will route the mutation through and any UI watching
        // queue events will reconcile.
        return;
      }
      router.refresh();
    },
  });

  function onPickStatus(s: TargetStatusValue) {
    setStatusOpen(false);
    if (s === target.status) return;
    statusMutation.mutate(s);
  }

  // --- owner (queued, optimistic + rollback on conflict)
  function onPickOwner(userId: string | null) {
    setOwnerOpen(false);
    if (userId === target.ownerUserId) return;
    const member = userId ? members.find((m) => m.userId === userId) : null;
    const previous = target;
    patchLocalTarget({
      ownerUserId: userId,
      ownerName: member?.name ?? null,
    });
    (async () => {
      try {
        const res = await dispatchMutation({
          action: "assignTarget",
          args: { id: target.id, ownerUserId: userId },
          userId: currentUserId,
          workspaceId: target.workspaceId,
          targetId: target.id,
          planId: target.planId,
        });
        if (res.kind === "conflict") {
          patchLocalTarget(previous);
          showNetworkErrorToast(res.error);
          return;
        }
        if (res.kind === "queued") {
          showToast({
            kind: "info",
            message: "Saved locally — will sync when you reconnect.",
          });
          return;
        }
        // applied — optimistic patch above already reflects the change;
        // refresh picks up any server normalization (timestamps etc).
        router.refresh();
      } catch (_err) {
        patchLocalTarget(previous);
        showNetworkErrorToast();
      }
    })();
  }

  // --- title (inline edit)
  function startEditTitle() {
    setTitleDraft(target.title);
    setTitleError(null);
    setEditingTitle(true);
  }

  async function commitTitle() {
    if (!editingTitle) return;
    const trimmed = titleDraft.trim();
    if (trimmed.length === 0) {
      setTitleError("Title is required.");
      return;
    }
    if (trimmed === target.title) {
      setEditingTitle(false);
      return;
    }
    setSavingTitle(true);
    setTitleError(null);
    // Optimistically apply the new title locally so the UI swaps even
    // while the mutation is in flight (or queued offline).
    patchLocalTarget({ title: trimmed });
    setEditingTitle(false);
    try {
      const res = await dispatchMutation({
        action: "updateTarget",
        args: { id: target.id, title: trimmed },
        userId: currentUserId,
        workspaceId: target.workspaceId,
        targetId: target.id,
        planId: target.planId,
      });
      setSavingTitle(false);
      if (res.kind === "conflict") {
        setTitleError(res.error);
        // Re-open the editor so the user can correct or cancel.
        setTitleDraft(trimmed);
        setEditingTitle(true);
        return;
      }
      if (res.kind === "queued") {
        showToast({
          kind: "info",
          message: "Saved locally — will sync when you reconnect.",
        });
        return;
      }
      router.refresh();
    } catch (_err) {
      setSavingTitle(false);
      showNetworkErrorToast();
    }
  }

  // --- notes (debounced auto-save)
  const notesDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (notesDraft === (target.notes ?? "")) return;
    if (notesDebounceRef.current) clearTimeout(notesDebounceRef.current);
    setNotesSaving(true);
    setNotesSaved(false);
    notesDebounceRef.current = setTimeout(async () => {
      try {
        const res = await dispatchMutation({
          action: "updateTarget",
          args: {
            id: target.id,
            notes: notesDraft.length === 0 ? null : notesDraft,
          },
          userId: currentUserId,
          workspaceId: target.workspaceId,
          targetId: target.id,
          planId: target.planId,
        });
        setNotesSaving(false);
        if (res.kind === "applied") {
          patchLocalTarget({
            notes: notesDraft.length === 0 ? null : notesDraft,
          });
          setNotesSaved(true);
          router.refresh();
        } else if (res.kind === "queued") {
          // Offline: keep the local notes; don't fire a toast for the
          // notes auto-save since it would interrupt every keystroke.
          patchLocalTarget({
            notes: notesDraft.length === 0 ? null : notesDraft,
          });
          setNotesSaved(true);
        } else {
          showNetworkErrorToast(res.error);
        }
      } catch (_err) {
        setNotesSaving(false);
        showNetworkErrorToast();
      }
    }, 600);
    return () => {
      if (notesDebounceRef.current) clearTimeout(notesDebounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notesDraft]);

  // --- due date
  async function commitDate() {
    setDatePickerOpen(false);
    const previous = target.dueDate;
    const next =
      dateDraft.length === 0 ? null : new Date(`${dateDraft}T00:00:00.000Z`).toISOString();
    if (next === previous) return;
    patchLocalTarget({ dueDate: next });
    try {
      const res = await dispatchMutation({
        action: "updateTarget",
        args: {
          id: target.id,
          dueDate: dateDraft.length === 0 ? null : dateDraft,
        },
        userId: currentUserId,
        workspaceId: target.workspaceId,
        targetId: target.id,
        planId: target.planId,
      });
      if (res.kind === "conflict") {
        patchLocalTarget({ dueDate: previous });
        showNetworkErrorToast(res.error);
        return;
      }
      if (res.kind === "queued") {
        showToast({
          kind: "info",
          message: "Saved locally — will sync when you reconnect.",
        });
        return;
      }
      router.refresh();
    } catch (_err) {
      patchLocalTarget({ dueDate: previous });
      showNetworkErrorToast();
    }
  }

  function onDelete() {
    setConfirmDeleteOpen(false);
    startDeleteTransition(async () => {
      // Optimistically remove from the plan-list cache + navigate away.
      // If the delete conflicts offline (target not found, plan read-
      // only), the conflict banner surfaces it and the user can dismiss.
      queryClient.setQueryData<ClientTarget[] | undefined>(
        targetKeys.planTargets(target.planId),
        (cached) => cached?.filter((t) => t.id !== target.id),
      );
      try {
        const res = await dispatchMutation({
          action: "deleteTarget",
          args: { id: target.id },
          userId: currentUserId,
          workspaceId: target.workspaceId,
          targetId: target.id,
          planId: target.planId,
        });
        if (res.kind === "conflict") {
          showNetworkErrorToast(res.error);
          // Best-effort restore — if cached is gone we can't fully undo.
          router.refresh();
          return;
        }
        if (res.kind === "queued") {
          showToast({
            kind: "info",
            message: "Deletion saved locally — will sync when you reconnect.",
          });
        }
        router.replace("/");
        router.refresh();
      } catch (_err) {
        showNetworkErrorToast();
        router.refresh();
      }
    });
  }

  const due = target.dueDate ? formatDueDate(new Date(target.dueDate)) : null;

  return (
    <main id="main" tabIndex={-1} className="flex min-h-screen flex-col bg-gray-50 pb-20">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white px-3 py-3">
        <Link
          href="/"
          aria-label="Back"
          className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <span className="text-sm font-medium text-gray-600">{workspaceName}</span>
        <div className="flex items-center gap-1">
          <NotificationBellPresentation unread={unreadCount} />
          {readOnly ? (
            <div className="w-10" aria-hidden />
          ) : (
            <button
              type="button"
              aria-label="More"
              onClick={() => setConfirmDeleteOpen(true)}
              className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
            >
              <MoreVertical className="h-5 w-5" />
            </button>
          )}
        </div>
      </header>

      {readOnly ? (
        <div className="mx-5 mt-4 rounded-md bg-gray-100 px-3 py-2 text-xs font-medium text-gray-600">
          This plan has ended. Target is read-only.
        </div>
      ) : null}

      <section className="px-5 pt-5">
        {editingTitle ? (
          <div>
            <Input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void commitTitle();
                }
                if (e.key === "Escape") {
                  setEditingTitle(false);
                  setTitleError(null);
                }
              }}
              invalid={!!titleError}
              disabled={savingTitle}
              className="h-12 text-lg font-semibold"
            />
            {titleError && (
              <p className="mt-1 text-sm text-red-600">{titleError}</p>
            )}
            <p className="mt-1 text-xs text-gray-500">
              {savingTitle ? "Saving…" : "Press Enter to save · Esc to cancel"}
            </p>
          </div>
        ) : readOnly ? (
          <h1 className="text-2xl font-semibold leading-snug text-gray-900">
            {target.title}
          </h1>
        ) : (
          <button
            type="button"
            onClick={startEditTitle}
            className="block w-full text-left text-2xl font-semibold leading-snug text-gray-900 hover:text-[#2E7D45]"
          >
            {target.title}
          </button>
        )}
      </section>

      <section className="mt-4 px-5">
        {readOnly ? (
          <StatusPill status={target.status} size="md" />
        ) : (
          <button
            type="button"
            onClick={() => setStatusOpen(true)}
            className="inline-flex items-center gap-2"
          >
            <StatusPill status={target.status} size="md" />
            <span className="text-xs text-gray-500">Tap to change</span>
          </button>
        )}
      </section>

      <section className="mt-5 space-y-3 px-5">
        <Field
          label="Owner"
          onClick={readOnly ? undefined : () => setOwnerOpen(true)}
          right={
            target.ownerName
              ? firstName(target.ownerName)
              : "Unassigned"
          }
          leading={
            <Avatar
              name={target.ownerName}
              unassigned={!target.ownerName}
              size="sm"
            />
          }
        />
        <Field
          label="Due date"
          onClick={
            readOnly
              ? undefined
              : () => {
                  setDateDraft(
                    target.dueDate ? isoDateInput(new Date(target.dueDate)) : "",
                  );
                  setDatePickerOpen(true);
                }
          }
          right={
            due ? (
              <span
                className={
                  due.tone === "danger"
                    ? "text-rose-600"
                    : due.tone === "warn"
                      ? "text-amber-700"
                      : "text-gray-700"
                }
              >
                {due.text}
              </span>
            ) : (
              <span className="text-gray-400">No due date</span>
            )
          }
          leading={<Calendar className="h-4 w-4 text-gray-500" />}
        />
      </section>

      <section className="mt-5 px-5">
        <Label htmlFor="notes">Notes</Label>
        <Textarea
          id="notes"
          value={notesDraft}
          onChange={(e) => setNotesDraft(e.target.value)}
          placeholder={readOnly ? "No notes" : "Anything worth remembering."}
          className="mt-1.5 min-h-30"
          disabled={readOnly}
          readOnly={readOnly}
        />
        {readOnly ? null : (
          <p className="mt-1 text-xs text-gray-500">
            {notesSaving
              ? "Saving…"
              : notesSaved
                ? "Saved"
                : "Auto-saves a moment after you stop typing."}
          </p>
        )}
      </section>

      <section className="mt-6 px-5">
        <h3 className="text-sm font-semibold text-gray-800">Activity</h3>
        <div className="mt-3">
          <ActivityLog rows={activity} />
        </div>
      </section>

      <StatusPicker
        open={statusOpen}
        current={target.status}
        onPick={onPickStatus}
        onClose={() => setStatusOpen(false)}
      />
      <OwnerPicker
        open={ownerOpen}
        current={target.ownerUserId}
        members={members}
        onPick={onPickOwner}
        onClose={() => setOwnerOpen(false)}
      />

      <Sheet
        open={datePickerOpen}
        onClose={() => setDatePickerOpen(false)}
        title="Set due date"
      >
        <Input
          type="date"
          value={dateDraft}
          onChange={(e) => setDateDraft(e.target.value)}
        />
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={() => {
              setDateDraft("");
            }}
          >
            Clear
          </Button>
          <Button type="button" className="flex-1" onClick={commitDate}>
            Save
          </Button>
        </div>
      </Sheet>

      <Sheet
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        title="Delete target?"
      >
        <p className="text-sm text-gray-600">
          This removes the target and its activity history. This action can&apos;t
          be undone.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={() => setConfirmDeleteOpen(false)}
            disabled={deletePending}
          >
            Cancel
          </Button>
          <button
            type="button"
            onClick={onDelete}
            disabled={deletePending}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-md bg-rose-600 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            {deletePending ? "Deleting…" : "Delete"}
          </button>
        </div>
      </Sheet>
    </main>
  );
}

function Field({
  label,
  onClick,
  right,
  leading,
}: {
  label: string;
  onClick?: () => void;
  right: React.ReactNode;
  leading?: React.ReactNode;
}) {
  const cls =
    "flex w-full items-center justify-between rounded-lg border border-gray-200 bg-white px-4 py-3 text-left";
  const inner = (
    <>
      <span className="flex items-center gap-3">
        {leading}
        <span className="text-sm font-medium text-gray-700">{label}</span>
      </span>
      <span className="text-sm">{right}</span>
    </>
  );
  if (!onClick) {
    return <div className={cls}>{inner}</div>;
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${cls} hover:border-gray-300 active:bg-gray-50`}
    >
      {inner}
    </button>
  );
}
