import "server-only";

import {
  Prisma,
  TargetStatus,
  type Notification,
  type TargetCadence,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { Tx } from "@/lib/db/idempotency";
import { todayUtc } from "@/lib/date";
import { notifyTargetCompletedByOther } from "@/lib/notifications/fan-out";

// Every mutation in this file writes a TargetActivity row in the same
// transaction. If anything bypasses these helpers (which it shouldn't), the
// activity log stops being consistent — that's the contract.
//
// Past / archived plans are read-only. Each mutation guard-fetches the parent
// plan (when present); if it's archived or its endsOn has passed, we throw
// PlanReadOnlyError, which the action layer translates to a clean field
// error. v2 targets don't carry a plan, so this guard simply doesn't fire.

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
  teamId: true,
  title: true,
  notes: true,
  status: true,
  cadence: true,
  startsOn: true,
  endsOn: true,
  completedAt: true,
  carriedOverFrom: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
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
  // v1 shape — when planId is provided we verify the plan and inherit
  // its read-only state. Retained for back-compat with already-existing
  // plan-scoped rows; no UI mints planId anymore.
  planId?: string | null;
  // v2 shape — teamId + cadence + (startsOn, endsOn) is the canonical
  // path. The action layer's Zod refine guarantees one of the two
  // shapes is complete; this layer trusts that.
  teamId?: string | null;
  cadence?: TargetCadence | null;
  startsOn?: Date | null;
  endsOn?: Date | null;
  title: string;
  notes?: string | null;
};

export async function createTargetInTx(
  tx: Tx,
  params: CreateTargetParams,
): Promise<TargetWithRelations | null> {
  const {
    workspaceId,
    userId,
    planId,
    teamId,
    cadence,
    startsOn,
    endsOn,
    ...rest
  } = params;

  if (planId) {
    const plan = await tx.plan.findFirst({
      where: { id: planId, workspaceId },
      select: { id: true, archivedAt: true, endsOn: true },
    });
    if (!plan) return null;
    assertPlanWritable(plan);
  }

  // v2 path: a teamId is supplied. The team must belong to this
  // workspace and not be archived.
  if (teamId) {
    const team = await tx.team.findFirst({
      where: { id: teamId, workspaceId },
      select: { id: true, archivedAt: true },
    });
    if (!team) return null;
    if (team.archivedAt) return null;
  }

  const target = await tx.target.create({
    data: {
      workspaceId,
      planId: planId ?? null,
      teamId: teamId ?? null,
      cadence: cadence ?? null,
      startsOn: startsOn ?? null,
      endsOn: endsOn ?? null,
      title: rest.title,
      notes: rest.notes ?? null,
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
        teamId: target.teamId,
        cadence: target.cadence,
        startsOn: target.startsOn ? target.startsOn.toISOString() : null,
        endsOn: target.endsOn ? target.endsOn.toISOString() : null,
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
  // v2 patches. Each is optional; `null` for the nullable ones means
  // "explicitly clear this field" (e.g. detach from team, drop cadence).
  teamId?: string | null;
  cadence?: TargetCadence | null;
  startsOn?: Date | null;
  endsOn?: Date | null;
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
  if (current.planId) {
    const plan = await tx.plan.findFirst({
      where: { id: current.planId, workspaceId },
      select: { archivedAt: true, endsOn: true },
    });
    if (plan) assertPlanWritable(plan);
  }

  if (patch.teamId) {
    const team = await tx.team.findFirst({
      where: { id: patch.teamId, workspaceId },
      select: { id: true, archivedAt: true },
    });
    if (!team) return null;
    if (team.archivedAt) return null;
  }

  // Unchecked variant lets us set FK scalars (teamId) directly. We
  // don't use any relation connect/disconnect operations in this
  // patch so the looser type is fine — and clearer than wrapping every
  // FK in { connect: { id } } / { disconnect: true }.
  const data: Prisma.TargetUncheckedUpdateInput = {};
  const changed: Record<
    string,
    { from: Prisma.InputJsonValue | null; to: Prisma.InputJsonValue | null }
  > = {};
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
  if (patch.teamId !== undefined && patch.teamId !== current.teamId) {
    data.teamId = patch.teamId;
    changed.teamId = { from: current.teamId, to: patch.teamId };
  }
  if (patch.cadence !== undefined && patch.cadence !== current.cadence) {
    data.cadence = patch.cadence;
    changed.cadence = { from: current.cadence, to: patch.cadence };
  }
  if (patch.startsOn !== undefined) {
    const currentMs = current.startsOn ? current.startsOn.getTime() : null;
    const nextMs = patch.startsOn ? patch.startsOn.getTime() : null;
    if (currentMs !== nextMs) {
      data.startsOn = patch.startsOn;
      changed.startsOn = {
        from: current.startsOn ? current.startsOn.toISOString() : null,
        to: patch.startsOn ? patch.startsOn.toISOString() : null,
      };
    }
  }
  if (patch.endsOn !== undefined) {
    const currentMs = current.endsOn ? current.endsOn.getTime() : null;
    const nextMs = patch.endsOn ? patch.endsOn.getTime() : null;
    if (currentMs !== nextMs) {
      data.endsOn = patch.endsOn;
      changed.endsOn = {
        from: current.endsOn ? current.endsOn.toISOString() : null,
        to: patch.endsOn ? patch.endsOn.toISOString() : null,
      };
    }
  }

  if (Object.keys(changed).length === 0) {
    return current;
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
  if (current.planId) {
    const plan = await tx.plan.findFirst({
      where: { id: current.planId, workspaceId },
      select: { archivedAt: true, endsOn: true },
    });
    if (plan) assertPlanWritable(plan);
  }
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

// assignTarget* was dropped — individual ownership belongs at the Task
// level (assigneeUserId). Targets are team-owned.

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
  if (target.planId) {
    const plan = await tx.plan.findFirst({
      where: { id: target.planId, workspaceId },
      select: { archivedAt: true, endsOn: true },
    });
    if (plan) assertPlanWritable(plan);
  }
  const result = await tx.target.deleteMany({
    where: { id, workspaceId },
  });
  if (result.count > 0) {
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

// Workspace member roster (still used by the task assignee picker, even
// though target owner is gone).
export async function getWorkspaceMembers(workspaceId: string) {
  return prisma.workspaceMember.findMany({
    where: { workspaceId },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { joinedAt: "asc" },
  });
}
