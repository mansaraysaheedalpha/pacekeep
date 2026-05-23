"use client";

// Translates an L2 mutation (action + args + optional server response)
// into the corresponding write against the local read-model store, and
// captures/restores pre-mutation snapshots so the drain can roll back
// on conflict without pulling the whole workspace.
//
// Called from three places:
//
//   1. enqueueAndDispatch (lib/offline/drain.ts) right after the row
//      is added to the L2 queue — applies the *predicted* local state
//      so the local store reflects the mutation immediately.
//
//   2. drainQueue right after a mutation transitions to "applied" —
//      replaces the predicted state with the server-confirmed shape
//      (real id for createTarget, server-issued timestamps, owner
//      relation, etc.).
//
//   3. drainQueue on "conflict" — restoreSnapshot(...) puts the
//      captured pre-state back, undoing the predicted apply.

import {
  deleteLocalActivity,
  deleteLocalTarget,
  getLocalNotification,
  getLocalTarget,
  listLocalMembers,
  putLocalActivity,
  putLocalNotification,
  putLocalTarget,
  swapLocalTargetAtomically,
} from "./store";
import type {
  LocalActivity,
  LocalNotification,
  LocalTarget,
} from "./types";
import type {
  QueuedMutation,
  QueueableAction,
} from "@/lib/offline/types";
import type { TargetStatusValue } from "@/lib/zod-schemas";

export type ApplySource = "predicted" | "server";

export type ApplyParams = {
  action: QueueableAction;
  args: Record<string, unknown>;
  clientOpId: string;
  source: ApplySource;
  serverResult?: unknown;
  userId: string;
  workspaceId: string;
};

// The server returns TargetWithRelations; after JSON round-trip
// through the action result, dates are ISO strings and relations are
// nested objects. This type captures what we actually receive on the
// client, not what Prisma claims to return.
type ServerTargetShape = {
  id: string;
  planId: string;
  workspaceId: string;
  title: string;
  notes: string | null;
  status: TargetStatusValue;
  dueDate: string | null;
  completedAt: string | null;
  ownerUserId: string | null;
  carriedOverFrom: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  owner?: { id: string; name: string; email: string } | null;
  creator?: { id: string; name: string } | null;
};

function toLocalTarget(t: ServerTargetShape): LocalTarget {
  return {
    id: t.id,
    planId: t.planId,
    workspaceId: t.workspaceId,
    title: t.title,
    notes: t.notes,
    status: t.status,
    dueDate: t.dueDate,
    completedAt: t.completedAt,
    ownerUserId: t.ownerUserId,
    ownerName: t.owner?.name ?? null,
    createdBy: t.createdBy,
    carriedOverFrom: t.carriedOverFrom,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

export async function applyMutationToLocalStore(
  params: ApplyParams,
): Promise<void> {
  // When the server confirms a mutation, drop the predicted activity
  // row we wrote at enqueue time. Otherwise the Target Detail activity
  // log shows two entries for the same event (the predicted one AND
  // the server-canonical one that arrives on the next bulk hydration).
  if (params.source === "server") {
    try {
      await deleteLocalActivity(`predicted:${params.clientOpId}`);
    } catch (_err) {
      // Best-effort cleanup. If the row never existed (e.g. deleteTarget
      // which doesn't write a predicted activity) deleteLocalActivity
      // is a no-op anyway.
    }
  }
  switch (params.action) {
    case "updateTargetStatus":
      await applyStatus(params);
      return;
    case "updateTarget":
      await applyUpdate(params);
      return;
    case "assignTarget":
      await applyAssign(params);
      return;
    case "createTarget":
      await applyCreate(params);
      return;
    case "deleteTarget":
      await applyDelete(params);
      return;
    case "markNotificationRead":
      await applyMarkRead(params);
      return;
  }
}

// --- per-action handlers ---------------------------------------------

async function applyStatus(params: ApplyParams): Promise<void> {
  if (params.source === "server" && params.serverResult) {
    await putLocalTarget(toLocalTarget(params.serverResult as ServerTargetShape));
    return;
  }
  const args = params.args as { id: string; status: TargetStatusValue };
  const existing = await getLocalTarget(args.id);
  if (!existing) return;
  const completedAt =
    args.status === "done"
      ? existing.completedAt ?? new Date().toISOString()
      : null;
  await putLocalTarget({
    ...existing,
    status: args.status,
    completedAt,
    updatedAt: new Date().toISOString(),
  });
}

async function applyUpdate(params: ApplyParams): Promise<void> {
  if (params.source === "server" && params.serverResult) {
    await putLocalTarget(toLocalTarget(params.serverResult as ServerTargetShape));
    return;
  }
  const args = params.args as {
    id: string;
    title?: string;
    notes?: string | null;
    dueDate?: string | null;
  };
  const existing = await getLocalTarget(args.id);
  if (!existing) return;
  await putLocalTarget({
    ...existing,
    title: args.title ?? existing.title,
    notes:
      args.notes === undefined ? existing.notes : args.notes,
    dueDate:
      args.dueDate === undefined
        ? existing.dueDate
        : args.dueDate
          ? new Date(`${args.dueDate}T00:00:00.000Z`).toISOString()
          : null,
    updatedAt: new Date().toISOString(),
  });
}

async function applyAssign(params: ApplyParams): Promise<void> {
  if (params.source === "server" && params.serverResult) {
    await putLocalTarget(toLocalTarget(params.serverResult as ServerTargetShape));
    return;
  }
  const args = params.args as { id: string; ownerUserId: string | null };
  const existing = await getLocalTarget(args.id);
  if (!existing) return;
  // Look up owner name from local members; may be null if members haven't
  // been hydrated yet (Slab 3 populates them). After server-confirm we'll
  // get the canonical ownerName from serverResult.owner.name.
  let ownerName: string | null = null;
  if (args.ownerUserId) {
    const members = await listLocalMembers(params.workspaceId);
    ownerName = members.find((m) => m.userId === args.ownerUserId)?.name ?? null;
  }
  await putLocalTarget({
    ...existing,
    ownerUserId: args.ownerUserId,
    ownerName,
    updatedAt: new Date().toISOString(),
  });
}

async function applyCreate(params: ApplyParams): Promise<void> {
  if (params.source === "server" && params.serverResult) {
    // Server-confirmed: swap the predicted (clientOpId) row for the
    // real one (server cuid) in a single IndexedDB transaction so list
    // views don't see a brief gap where the temp row is gone but the
    // real one hasn't landed yet.
    const next = toLocalTarget(params.serverResult as ServerTargetShape);
    await swapLocalTargetAtomically(params.clientOpId, next);
    return;
  }
  const args = params.args as {
    planId: string;
    title: string;
    notes?: string;
    ownerUserId?: string;
    dueDate?: string;
  };
  let ownerName: string | null = null;
  if (args.ownerUserId) {
    const members = await listLocalMembers(params.workspaceId);
    ownerName = members.find((m) => m.userId === args.ownerUserId)?.name ?? null;
  }
  const now = new Date().toISOString();
  await putLocalTarget({
    id: params.clientOpId, // temporary id — replaced on server-confirm
    planId: args.planId,
    workspaceId: params.workspaceId,
    title: args.title,
    notes: args.notes ?? null,
    status: "todo",
    dueDate: args.dueDate
      ? new Date(`${args.dueDate}T00:00:00.000Z`).toISOString()
      : null,
    completedAt: null,
    ownerUserId: args.ownerUserId ?? null,
    ownerName,
    createdBy: params.userId,
    carriedOverFrom: null,
    createdAt: now,
    updatedAt: now,
  });
}

async function applyDelete(params: ApplyParams): Promise<void> {
  // Both predicted and server: just delete the row. The server-result
  // for deleteTargetAction is { id } — nothing to write.
  const args = params.args as { id: string };
  await deleteLocalTarget(args.id);
}

async function applyMarkRead(params: ApplyParams): Promise<void> {
  // Predicted and server both write readAt=now into the local
  // notification row. The server response shape is just { id } so
  // there's no canonical data to overwrite with — same effect both
  // paths. Server-side mark-read is naturally idempotent (UPDATE
  // ... WHERE readAt IS NULL), so re-runs are harmless.
  const args = params.args as { id: string };
  const existing = await getLocalNotification(args.id);
  if (!existing || existing.readAt) return;
  await putLocalNotification({ ...existing, readAt: new Date().toISOString() });
}

// --- snapshot / rollback ---------------------------------------------

// What we save before applying a predicted mutation, so we can roll
// back on conflict. The shape varies per action; the discriminant is
// `kind`. Stored as JSON inside the queue row.
export type MutationSnapshot =
  | { kind: "target_before"; target: LocalTarget }
  | { kind: "target_was_absent"; id: string }
  | { kind: "create"; tempId: string }
  | { kind: "notification_before"; notification: LocalNotification }
  | { kind: "notification_was_absent"; id: string };

// captureSnapshot reads the local store BEFORE the predicted apply
// runs and produces a value that restoreSnapshot can use to undo it.
//
// For mutations that overwrite an existing target row (status / update /
// assign / delete) we store the row verbatim. For createTarget we
// store the temp id we're about to insert so restore can delete it.
export async function captureSnapshot(
  action: QueueableAction,
  args: Record<string, unknown>,
  clientOpId: string,
): Promise<MutationSnapshot | null> {
  if (action === "createTarget") {
    return { kind: "create", tempId: clientOpId };
  }
  if (
    action === "updateTargetStatus" ||
    action === "updateTarget" ||
    action === "assignTarget" ||
    action === "deleteTarget"
  ) {
    const id = (args as { id: string }).id;
    const target = await getLocalTarget(id);
    if (target) return { kind: "target_before", target };
    return { kind: "target_was_absent", id };
  }
  if (action === "markNotificationRead") {
    const id = (args as { id: string }).id;
    const notification = await getLocalNotification(id);
    if (notification) return { kind: "notification_before", notification };
    return { kind: "notification_was_absent", id };
  }
  return null;
}

// Restore a captured snapshot on conflict. Cheap — at most one
// IndexedDB write per snapshot.
export async function restoreSnapshot(
  snapshot: unknown,
): Promise<void> {
  if (!snapshot || typeof snapshot !== "object") return;
  const s = snapshot as MutationSnapshot;
  switch (s.kind) {
    case "target_before":
      await putLocalTarget(s.target);
      return;
    case "target_was_absent":
      // The mutation wrote a row to a previously-empty slot — undo by
      // deleting. (Shouldn't really happen for update*/assign/status
      // since we only apply if the row existed, but defensive.)
      await deleteLocalTarget(s.id);
      return;
    case "create":
      // Drop the predicted-create temp row.
      await deleteLocalTarget(s.tempId);
      return;
    case "notification_before":
      // Put the pre-mark-read row back (readAt was null; restoring
      // surfaces it as unread again).
      await putLocalNotification(s.notification);
      return;
    case "notification_was_absent":
      // Mutation wrote to a slot that wasn't local-cached — nothing
      // useful to undo, no-op.
      return;
  }
}

// --- predicted activity row -----------------------------------------

// Each mutation writes a corresponding LocalActivity row at predicted-
// apply time so the Target Detail activity log updates instantly,
// online or offline. The server canonical activity rows come in via
// the next bulk hydration; for now we tag the predicted rows so a
// later cleanup can identify them.
//
// id format: "predicted:" + clientOpId — unique, won't collide with
// server cuids, easy to grep for in DevTools.
export async function writePredictedActivity(
  params: ApplyParams,
): Promise<void> {
  const id = `predicted:${params.clientOpId}`;
  const now = new Date().toISOString();
  const base = {
    id,
    workspaceId: params.workspaceId,
    userId: params.userId,
    userName: null as string | null,
    createdAt: now,
  };

  switch (params.action) {
    case "createTarget": {
      const args = params.args as { planId: string; title: string };
      const activity: LocalActivity = {
        ...base,
        targetId: params.clientOpId,
        action: "created",
        payload: { title: args.title, predicted: true },
      };
      await putLocalActivity(activity);
      return;
    }
    case "updateTargetStatus": {
      const args = params.args as { id: string; status: TargetStatusValue };
      const previous = await getLocalTarget(args.id);
      const activity: LocalActivity = {
        ...base,
        targetId: args.id,
        action: "status_changed",
        payload: {
          from: previous?.status ?? null,
          to: args.status,
          predicted: true,
        },
      };
      await putLocalActivity(activity);
      return;
    }
    case "assignTarget": {
      const args = params.args as { id: string; ownerUserId: string | null };
      const previous = await getLocalTarget(args.id);
      let toName: string | null = null;
      if (args.ownerUserId) {
        const members = await listLocalMembers(params.workspaceId);
        toName =
          members.find((m) => m.userId === args.ownerUserId)?.name ?? null;
      }
      const activity: LocalActivity = {
        ...base,
        targetId: args.id,
        action: "assigned",
        payload: {
          from: previous?.ownerUserId ?? null,
          to: args.ownerUserId,
          toName,
          predicted: true,
        },
      };
      await putLocalActivity(activity);
      return;
    }
    case "updateTarget": {
      const args = params.args as {
        id: string;
        title?: string;
        notes?: string | null;
        dueDate?: string | null;
      };
      const previous = await getLocalTarget(args.id);
      // Same heuristic as the server: notes_added when only notes change
      // and they were previously empty.
      const fields: string[] = [];
      if (args.title !== undefined) fields.push("title");
      if (args.notes !== undefined) fields.push("notes");
      if (args.dueDate !== undefined) fields.push("dueDate");
      const isNoteAdd =
        fields.length === 1 &&
        fields[0] === "notes" &&
        (previous?.notes ?? "").trim().length === 0 &&
        (args.notes ?? "").trim().length > 0;
      const activity: LocalActivity = {
        ...base,
        targetId: args.id,
        action: isNoteAdd ? "note_added" : "updated",
        payload: { fields, predicted: true },
      };
      await putLocalActivity(activity);
      return;
    }
    case "deleteTarget": {
      // Cascade in the schema removes activity rows on the server. We
      // don't need to predict an activity row that's about to be gone.
      return;
    }
  }
}
