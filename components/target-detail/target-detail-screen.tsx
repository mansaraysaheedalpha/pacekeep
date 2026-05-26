"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { ArrowLeft, Calendar, MoreVertical, Trash2 } from "lucide-react";

// L3 Slab 4: the target row rendered here comes from the local IndexedDB
// read-model via useLocalTarget. Optimistic state for mutations no
// longer lives in this component — the L2 dispatcher writes the
// predicted local-store row on enqueue (Slab 2), this component's
// hook re-renders, and the UI updates instantly. Server-confirmed
// shape overwrites on apply. Conflicts trigger a hydrate-from-server
// in the drain (drain.ts) which restores truth.
//
// All UI-ephemeral state (which sheet is open, draft text in inputs,
// etc.) still lives in React state because it's not data — it's
// transient interaction.

import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { Textarea } from "@/components/ui/textarea";
import { NotificationBellPresentation } from "@/components/notifications/notification-bell-presentation";
import {
  type ClientMember,
  type ClientTarget,
} from "@/components/current-plan/types";
import { firstName, formatDueDate } from "@/lib/date";
import type { TargetStatusValue } from "@/lib/zod-schemas";
import { ActivityLog } from "./activity-log";
import { OwnerPicker } from "./owner-picker";
import { StatusPicker } from "./status-picker";
import { TasksSection } from "./tasks-section";
import type { ClientActivityRow, ClientTask } from "./types";
import { targetShareMessage, whatsappShareUrl } from "@/lib/whatsapp";
import { WhatsAppIcon } from "@/components/icons/whatsapp";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { dispatchMutation } from "@/lib/offline/drain";
import {
  useLocalActivityForTarget,
  useLocalTarget,
} from "@/lib/local/hooks";
import type { LocalActivity, LocalTarget } from "@/lib/local/types";

function isoDateInput(d: Date | null): string {
  if (!d) return "";
  return d.toISOString().slice(0, 10);
}

// The page passes a ClientTarget; the local store wants a LocalTarget.
// LocalTarget is a strict superset (adds createdBy + carriedOverFrom).
// We fill the extras with null on the seed — by the time hydration
// runs (or any prior local write happened), the real values overwrite.
function seedLocalFromClient(t: ClientTarget): LocalTarget {
  return {
    ...t,
    createdBy: null,
    carriedOverFrom: null,
  };
}

export function TargetDetailScreen({
  workspaceName,
  initialTarget,
  initialActivity,
  initialTasks = [],
  members,
  readOnly = false,
  unreadCount = 0,
  currentUserId,
}: {
  workspaceName: string;
  initialTarget: ClientTarget;
  initialActivity: ClientActivityRow[];
  // Server-rendered tasks under this target. Mutations route through
  // the L2 dispatcher; the page does router.refresh() on apply, which
  // re-renders this prop. L3 local-store wiring for tasks is a future
  // chunk — until then there's no optimistic UI for task changes.
  initialTasks?: ClientTask[];
  members: ClientMember[];
  readOnly?: boolean;
  unreadCount?: number;
  currentUserId: string;
}) {
  const router = useRouter();

  // L3: target is read from the local store. The hook seeds from the
  // server-rendered initialTarget on first paint, then re-reads from
  // IndexedDB and subscribes to store changes. Mutations going through
  // dispatchMutation update the local store; this hook re-renders.
  const target = useLocalTarget(
    initialTarget.id,
    seedLocalFromClient(initialTarget),
  );

  // L3 Final: activity rows come from the local store. The L2 dispatcher
  // writes a predicted activity row on every mutation (see
  // writePredictedActivity in lib/local/apply.ts), so the log updates
  // instantly online OR offline. Server-canonical rows replace the
  // predicted ones on the next bulk hydration.
  const activitySeed: LocalActivity[] = useMemo(
    () =>
      initialActivity.map((a) => ({
        id: a.id,
        targetId: initialTarget.id,
        workspaceId: initialTarget.workspaceId,
        userId: a.userId,
        userName: a.userName,
        action: a.action,
        payload: a.payload,
        createdAt: a.createdAt,
      })),
    [initialActivity, initialTarget.id, initialTarget.workspaceId],
  );
  const activity = useLocalActivityForTarget(initialTarget.id, activitySeed);

  const [statusOpen, setStatusOpen] = useState(false);
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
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

  // --- status ----------------------------------------------------------
  // No more onMutate optimistic patch — the L2 dispatcher writes the
  // predicted state to the local store, which our useLocalTarget hook
  // picks up. No rollback wiring either — the drain's hydrate-on-
  // conflict restores truth from the server.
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
      return result.kind;
    },
    onError: () => showNetworkErrorToast(),
    onSuccess: (kind) => {
      if (kind === "queued") {
        showToast({
          kind: "info",
          message: "Saved locally — will sync when you reconnect.",
        });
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

  // --- owner -----------------------------------------------------------
  function onPickOwner(userId: string | null) {
    setOwnerOpen(false);
    if (userId === target.ownerUserId) return;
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
        showNetworkErrorToast();
      }
    })();
  }

  // --- title (inline edit) ---------------------------------------------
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

  // --- notes (debounced auto-save) ------------------------------------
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
          setNotesSaved(true);
          router.refresh();
        } else if (res.kind === "queued") {
          // Notes auto-save doesn't fire a toast on every keystroke — too
          // noisy. The OfflineIndicator tells the user the device state.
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

  // --- due date --------------------------------------------------------
  async function commitDate() {
    setDatePickerOpen(false);
    const previousIso = target.dueDate;
    const nextIso =
      dateDraft.length === 0
        ? null
        : new Date(`${dateDraft}T00:00:00.000Z`).toISOString();
    if (nextIso === previousIso) return;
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
      showNetworkErrorToast();
    }
  }

  // --- share -----------------------------------------------------------
  // Builds the wa.me URL on the client so the link uses live origin
  // without depending on NEXT_PUBLIC_SITE_URL. Tap recipients land on
  // the target detail page (or /signin if not authed).
  function onShareOnWhatsApp() {
    setOptionsOpen(false);
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const text = targetShareMessage({
      title: target.title,
      dueDate: target.dueDate,
      origin,
      targetId: target.id,
    });
    window.open(whatsappShareUrl(text), "_blank", "noopener,noreferrer");
  }

  // --- delete ----------------------------------------------------------
  function onDelete() {
    setConfirmDeleteOpen(false);
    startDeleteTransition(async () => {
      // L3 Slab 5 made Current Plan read from the local store, so the
      // L2 dispatcher's predicted-apply delete propagates to the list
      // automatically. No manual cache writes needed.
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
              aria-label="More options"
              onClick={() => setOptionsOpen(true)}
              className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
            >
              <MoreVertical className="h-5 w-5" />
            </button>
          )}
        </div>
      </header>

      {readOnly ? (
        <section className="border-b border-gray-100 bg-gray-50 px-5 py-2 text-center text-xs font-medium text-gray-500">
          Read-only — this plan has ended or been archived.
        </section>
      ) : null}

      <section className="px-5 pt-5">
        {editingTitle ? (
          <div className="space-y-2">
            <Input
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void commitTitle();
                } else if (e.key === "Escape") {
                  setEditingTitle(false);
                  setTitleError(null);
                }
              }}
              autoFocus
              invalid={!!titleError}
              disabled={savingTitle}
              className="text-xl font-semibold"
            />
            {titleError ? (
              <p className="text-sm text-red-600">{titleError}</p>
            ) : null}
          </div>
        ) : (
          <button
            type="button"
            onClick={readOnly ? undefined : startEditTitle}
            disabled={readOnly}
            className="-mx-1 w-full rounded px-1 text-left text-xl font-semibold leading-tight text-gray-900 hover:bg-gray-100 disabled:hover:bg-transparent"
          >
            {target.title}
          </button>
        )}
      </section>

      <section className="mt-5 px-5">
        <button
          type="button"
          onClick={readOnly ? undefined : () => setStatusOpen(true)}
          disabled={readOnly}
          className="inline-flex items-center gap-2 disabled:opacity-60"
        >
          <StatusPill status={target.status} size="md" />
          {readOnly ? null : (
            <span className="text-xs text-gray-500">Tap to change</span>
          )}
        </button>
      </section>

      <section className="mt-5 grid grid-cols-1 gap-3 px-5 sm:grid-cols-2">
        <button
          type="button"
          onClick={readOnly ? undefined : () => setOwnerOpen(true)}
          disabled={readOnly}
          className="flex items-center justify-between rounded-xl border border-gray-200 bg-white p-3 text-left disabled:opacity-60"
        >
          <div className="flex items-center gap-3">
            <Avatar
              name={target.ownerName}
              unassigned={!target.ownerName}
              size="md"
            />
            <div>
              <p className="text-xs text-gray-500">Owner</p>
              <p className="text-sm font-medium text-gray-900">
                {target.ownerName ? firstName(target.ownerName) : "Unassigned"}
              </p>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={readOnly ? undefined : () => setDatePickerOpen(true)}
          disabled={readOnly}
          className="flex items-center justify-between rounded-xl border border-gray-200 bg-white p-3 text-left disabled:opacity-60"
        >
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-full bg-gray-100 text-gray-700">
              <Calendar className="h-5 w-5" aria-hidden />
            </div>
            <div>
              <p className="text-xs text-gray-500">Due</p>
              <p
                className={
                  due
                    ? due.tone === "danger"
                      ? "text-sm font-medium text-rose-600"
                      : due.tone === "warn"
                        ? "text-sm font-medium text-amber-700"
                        : "text-sm font-medium text-gray-900"
                    : "text-sm font-medium text-gray-500"
                }
              >
                {due ? due.text : "No due date"}
              </p>
            </div>
          </div>
        </button>
      </section>

      <section className="mt-5 px-5">
        <div className="mb-1 flex items-center justify-between">
          <Label htmlFor="notes-textarea">Notes</Label>
          <span className="text-xs text-gray-500" aria-live="polite">
            {notesSaving ? "Saving…" : notesSaved ? "Saved" : ""}
          </span>
        </div>
        <Textarea
          id="notes-textarea"
          value={notesDraft}
          onChange={(e) => setNotesDraft(e.target.value)}
          disabled={readOnly}
          placeholder="Add context, links, blockers…"
          className="min-h-[120px] disabled:bg-gray-50"
        />
      </section>

      <TasksSection
        initialTasks={initialTasks}
        members={members}
        currentUserId={currentUserId}
        workspaceId={target.workspaceId}
        targetId={target.id}
        readOnly={readOnly}
      />

      <section className="mt-6 px-5">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
          Activity
        </h3>
        <ActivityLog rows={activity} />
      </section>

      <StatusPicker
        open={statusOpen}
        current={target.status}
        onClose={() => setStatusOpen(false)}
        onPick={onPickStatus}
      />

      <OwnerPicker
        open={ownerOpen}
        current={target.ownerUserId}
        members={members}
        onClose={() => setOwnerOpen(false)}
        onPick={onPickOwner}
      />

      <Sheet
        open={datePickerOpen}
        onClose={() => setDatePickerOpen(false)}
        title="Due date"
      >
        <div className="space-y-3">
          <Input
            type="date"
            value={dateDraft}
            onChange={(e) => setDateDraft(e.target.value)}
          />
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setDateDraft("");
                void commitDate();
              }}
              className="flex-1"
            >
              Clear
            </Button>
            <Button onClick={commitDate} className="flex-1">
              Save
            </Button>
          </div>
        </div>
      </Sheet>

      <Sheet
        open={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        title="Target options"
      >
        <ul className="space-y-1">
          <li>
            <button
              type="button"
              onClick={onShareOnWhatsApp}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-3 text-left text-sm font-medium text-gray-800 hover:bg-gray-50"
            >
              <WhatsAppIcon className="h-4 w-4" />
              Share on WhatsApp
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => {
                setOptionsOpen(false);
                setConfirmDeleteOpen(true);
              }}
              className="flex w-full items-center rounded-lg px-3 py-3 text-left text-sm font-medium text-rose-700 hover:bg-rose-50"
            >
              Delete target
            </button>
          </li>
        </ul>
      </Sheet>

      <Sheet
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        title="Delete target?"
      >
        <p className="text-sm text-gray-600">
          This removes the target and its activity history. It can&apos;t be undone.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            variant="secondary"
            onClick={() => setConfirmDeleteOpen(false)}
            className="flex-1"
          >
            Cancel
          </Button>
          <Button
            onClick={onDelete}
            disabled={deletePending}
            className="flex-1 bg-rose-600 text-white hover:bg-rose-700"
          >
            <Trash2 className="mr-1 h-4 w-4" />
            {deletePending ? "Deleting…" : "Delete"}
          </Button>
        </div>
      </Sheet>
    </main>
  );
}
