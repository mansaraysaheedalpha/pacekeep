"use client";

// Translates an L2 mutation (action + args + optional server response)
// into the corresponding write against the local read-model store.
//
// Called from two places:
//
//   1. enqueueAndDispatch (lib/offline/drain.ts) right after the row
//      is added to the L2 queue — applies the *predicted* local state
//      so the local store reflects the mutation immediately. Offline:
//      this is the last write that happens for this mutation until
//      reconnect.
//
//   2. drainQueue right after a mutation transitions to "applied" —
//      replaces the predicted state with the server-confirmed shape
//      (real id for createTarget, server-issued timestamps, owner
//      relation, etc.).
//
// For "conflict" we deliberately do nothing in this slab — the
// predicted state stays in the local store and the user dismisses
// via the ConflictBanner. A future slab snapshots the previous row
// at predict-time and rolls back on conflict.

import {
  deleteLocalTarget,
  getLocalTarget,
  listLocalMembers,
  putLocalTarget,
} from "./store";
import type { LocalTarget } from "./types";
import type { QueueableAction } from "@/lib/offline/types";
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
    // Server-confirmed: drop the predicted row (id = clientOpId) and
    // insert the real one (id = server cuid). The subscribeLocalStore
    // listener fan-out fires for both writes so list views reconcile.
    await deleteLocalTarget(params.clientOpId);
    await putLocalTarget(toLocalTarget(params.serverResult as ServerTargetShape));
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
