import "server-only";

import { Prisma, TargetStatus, type Notification } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { Tx } from "@/lib/db/idempotency";
import { todayUtc } from "@/lib/date";
import {
  notifyTargetAssigned,
  notifyTargetCompletedByOther,
} from "@/lib/notifications/fan-out";

// Every mutation in this file writes a TargetActivity row in the same
// transaction. If anything bypasses these helpers (which it shouldn't), the
// activity log stops being consistent — that's the contract.
//
// Past / archived plans are read-only. Each mutation guard-fetches the parent
// plan; if it's archived or its endsOn has passed, we throw PlanReadOnlyError,
// which the action layer translates to a clean field error.

export class PlanReadOnlyError extends Error {
  constructor() {
    super("plan is read-only");
    this.name = "PlanReadOnlyError";
  }
}

function assertPlanWritable(plan: { archivedAt: Date | null; endsOn: Date }, now: Date = new Date()) {
  if (plan.archivedAt) throw new PlanReadOnlyError();
  if (plan.endsOn.getTime() < todayUtc(now).getTime()) {
    throw new PlanReadOnlyError();
  }
}

const targetSelect = {
  id: true,
  planId: true,
  workspaceId: true,
  title: true,
  notes: true,
  status: true,
  dueDate: true,
  completedAt: true,
  ownerUserId: true,
  carriedOverFrom: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
  owner: { select: { id: true, name: true, email: true } },
  creator: { select: { id: true, name: true } },
} satisfies Prisma.TargetSelect;

export type TargetWithRelations = Prisma.TargetGetPayload<{
  select: typeof targetSelect;
}>;

export async function getTargetsForPlan(
  workspaceId: string,
  planId: string,
): Promise<TargetWithRelations[]> {
  return prisma.target.findMany({
    where: { workspaceId, planId },
    select: targetSelect,
    orderBy: [{ createdAt: "asc" }],
  });
}

export async function getTargetById(
  workspaceId: string,
  id: string,
): Promise<TargetWithRelations | null> {
  return prisma.target.findFirst({
    where: { id, workspaceId },
    select: targetSelect,
  });
}

export async function getTargetActivity(workspaceId: string, targetId: string) {
  return prisma.targetActivity.findMany({
    where: { workspaceId, targetId },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
  });
}

export type CreateTargetParams = {
  workspaceId: string;
  userId: string;
  planId: string;
  title: string;
  notes?: string | null;
  ownerUserId?: string | null;
  dueDate?: Date | null;
};

export async function createTargetInTx(
  tx: Tx,
  params: CreateTargetParams,
): Promise<TargetWithRelations | null> {
  const { workspaceId, userId, planId, ...rest } = params;

  // Verify the plan belongs to this workspace before writing the target.
  const plan = await tx.plan.findFirst({
    where: { id: planId, workspaceId },
    select: { id: true, archivedAt: true, endsOn: true },
  });
  if (!plan) return null;
  assertPlanWritable(plan);

  const target = await tx.target.create({
    data: {
      workspaceId,
      planId,
      title: rest.title,
      notes: rest.notes ?? null,
      ownerUserId: rest.ownerUserId ?? null,
      dueDate: rest.dueDate ?? null,
      createdBy: userId,
    },
    select: targetSelect,
  });

  await tx.targetActivity.create({
    data: {
      workspaceId,
      targetId: target.id,
      userId,
      action: "created",
      payload: {
        title: target.title,
        ownerUserId: target.ownerUserId,
        dueDate: target.dueDate ? target.dueDate.toISOString() : null,
      },
    },
  });

  return target;
}

export async function createTarget(
  params: CreateTargetParams,
): Promise<TargetWithRelations | null> {
  return prisma.$transaction((tx) => createTargetInTx(tx, params));
}

export type UpdateTargetParams = {
  workspaceId: string;
  userId: string;
  id: string;
  title?: string;
  notes?: string | null;
  dueDate?: Date | null;
};

export async function updateTargetInTx(
  tx: Tx,
  params: UpdateTargetParams,
): Promise<TargetWithRelations | null> {
  const { workspaceId, userId, id, ...patch } = params;

  const current = await tx.target.findFirst({
    where: { id, workspaceId },
    select: targetSelect,
  });
  if (!current) return null;
  const plan = await tx.plan.findFirst({
    where: { id: current.planId, workspaceId },
    select: { archivedAt: true, endsOn: true },
  });
  if (plan) assertPlanWritable(plan);

  const data: Prisma.TargetUpdateInput = {};
  const changed: Record<string, { from: Prisma.InputJsonValue | null; to: Prisma.InputJsonValue | null }> = {};
  let didNotesAdd = false;

  if (patch.title !== undefined && patch.title !== current.title) {
    data.title = patch.title;
    changed.title = { from: current.title, to: patch.title };
  }
  if (patch.notes !== undefined && patch.notes !== current.notes) {
    data.notes = patch.notes;
    changed.notes = { from: current.notes, to: patch.notes };
    didNotesAdd =
      (current.notes ?? "").trim().length === 0 &&
      (patch.notes ?? "").trim().length > 0;
  }
  if (patch.dueDate !== undefined) {
    const currentMs = current.dueDate ? current.dueDate.getTime() : null;
    const nextMs = patch.dueDate ? patch.dueDate.getTime() : null;
    if (currentMs !== nextMs) {
      data.dueDate = patch.dueDate;
      changed.dueDate = {
        from: current.dueDate ? current.dueDate.toISOString() : null,
        to: patch.dueDate ? patch.dueDate.toISOString() : null,
      };
    }
  }

  if (Object.keys(changed).length === 0) {
    return current; // no-op
  }

  const updated = await tx.target.update({
    where: { id },
    data,
    select: targetSelect,
  });

  await tx.targetActivity.create({
    data: {
      workspaceId,
      targetId: id,
      userId,
      // First time notes are filled in gets its own action — feels meaningful.
      action: didNotesAdd && Object.keys(changed).length === 1 ? "note_added" : "updated",
      payload: { changed } as Prisma.InputJsonValue,
    },
  });

  return updated;
}

export async function updateTarget(
  params: UpdateTargetParams,
): Promise<TargetWithRelations | null> {
  return prisma.$transaction((tx) => updateTargetInTx(tx, params));
}

// Mutation result type that also carries any notification rows the
// transaction minted, so the action layer can dispatch push after commit.
export type TargetMutationResult = {
  target: TargetWithRelations;
  notifications: Notification[];
};

export type UpdateTargetStatusParams = {
  workspaceId: string;
  userId: string;
  id: string;
  status: TargetStatus;
};

export async function updateTargetStatusInTx(
  tx: Tx,
  params: UpdateTargetStatusParams,
): Promise<TargetMutationResult | null> {
  const { workspaceId, userId, id, status } = params;

  const current = await tx.target.findFirst({
    where: { id, workspaceId },
    select: targetSelect,
  });
  if (!current) return null;
  const plan = await tx.plan.findFirst({
    where: { id: current.planId, workspaceId },
    select: { archivedAt: true, endsOn: true },
  });
  if (plan) assertPlanWritable(plan);
  if (current.status === status) {
    return { target: current, notifications: [] };
  }

  const completedAt =
    status === "done" ? current.completedAt ?? new Date() : null;

  const updated = await tx.target.update({
    where: { id },
    data: { status, completedAt },
    select: targetSelect,
  });

  await tx.targetActivity.create({
    data: {
      workspaceId,
      targetId: id,
      userId,
      action: "status_changed",
      payload: { from: current.status, to: status },
    },
  });

  // Notify the creator when someone else marks their target done.
  const notifications: Notification[] = [];
  if (
    status === "done" &&
    current.status !== "done" &&
    current.createdBy &&
    current.createdBy !== userId
  ) {
    const actor = await tx.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });
    const n = await notifyTargetCompletedByOther(tx, {
      workspaceId,
      targetId: id,
      planId: current.planId,
      targetTitle: current.title,
      actorUserId: userId,
      actorName: actor?.name ?? "Someone",
      creatorUserId: current.createdBy,
    });
    if (n) notifications.push(n);
  }

  return { target: updated, notifications };
}

export async function updateTargetStatus(
  params: UpdateTargetStatusParams,
): Promise<TargetMutationResult | null> {
  return prisma.$transaction((tx) => updateTargetStatusInTx(tx, params));
}

export type AssignTargetParams = {
  workspaceId: string;
  userId: string;
  id: string;
  ownerUserId: string | null;
};

export async function assignTargetInTx(
  tx: Tx,
  params: AssignTargetParams,
): Promise<TargetMutationResult | null> {
  const { workspaceId, userId, id, ownerUserId } = params;

  const current = await tx.target.findFirst({
    where: { id, workspaceId },
    select: targetSelect,
  });
  if (!current) return null;
  const plan = await tx.plan.findFirst({
    where: { id: current.planId, workspaceId },
    select: { archivedAt: true, endsOn: true },
  });
  if (plan) assertPlanWritable(plan);
  if (current.ownerUserId === ownerUserId) {
    return { target: current, notifications: [] };
  }

  // If assigning to someone, ensure they're a member of the same workspace.
  let newOwnerName: string | null = null;
  if (ownerUserId) {
    const member = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: ownerUserId } },
      include: { user: { select: { name: true } } },
    });
    if (!member) return null;
    newOwnerName = member.user.name;
  }

  const updated = await tx.target.update({
    where: { id },
    data: { ownerUserId },
    select: targetSelect,
  });

  await tx.targetActivity.create({
    data: {
      workspaceId,
      targetId: id,
      userId,
      action: "assigned",
      payload: {
        from: current.ownerUserId,
        to: ownerUserId,
        toName: newOwnerName,
      },
    },
  });

  // Notify the new owner if it's not the actor themselves.
  const notifications: Notification[] = [];
  if (ownerUserId && ownerUserId !== userId) {
    const actor = await tx.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });
    const n = await notifyTargetAssigned(tx, {
      workspaceId,
      targetId: id,
      planId: current.planId,
      targetTitle: current.title,
      actorUserId: userId,
      actorName: actor?.name ?? "Someone",
      recipientUserId: ownerUserId,
    });
    if (n) notifications.push(n);
  }

  return { target: updated, notifications };
}

export async function assignTarget(
  params: AssignTargetParams,
): Promise<TargetMutationResult | null> {
  return prisma.$transaction((tx) => assignTargetInTx(tx, params));
}

export type DeleteTargetParams = {
  workspaceId: string;
  id: string;
};

export async function deleteTargetInTx(
  tx: Tx,
  params: DeleteTargetParams,
): Promise<boolean> {
  const { workspaceId, id } = params;
  const target = await tx.target.findFirst({
    where: { id, workspaceId },
    select: { id: true, planId: true },
  });
  if (!target) return false;
  const plan = await tx.plan.findFirst({
    where: { id: target.planId, workspaceId },
    select: { archivedAt: true, endsOn: true },
  });
  if (plan) assertPlanWritable(plan);
  // Cascade in the schema removes TargetActivity rows automatically. No
  // farewell activity row — the target no longer exists to attach it to.
  const result = await tx.target.deleteMany({
    where: { id, workspaceId },
  });
  if (result.count > 0) {
    // Tombstone so delta-sync clients can drop the row from their
    // local stores. Upsert because if the same target was previously
    // deleted (and somehow recreated and re-deleted with the same id —
    // shouldn't happen with cuids, but defensive) we just refresh the
    // deletedAt timestamp.
    await tx.tombstone.upsert({
      where: {
        workspaceId_entityType_entityId: {
          workspaceId,
          entityType: "target",
          entityId: id,
        },
      },
      create: { workspaceId, entityType: "target", entityId: id },
      update: { deletedAt: new Date() },
    });
  }
  return result.count > 0;
}

export async function deleteTarget(params: DeleteTargetParams): Promise<boolean> {
  return prisma.$transaction((tx) => deleteTargetInTx(tx, params));
}

// For the owner-picker sheet on Target Detail.
export async function getWorkspaceMembers(workspaceId: string) {
  return prisma.workspaceMember.findMany({
    where: { workspaceId },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { joinedAt: "asc" },
  });
}
