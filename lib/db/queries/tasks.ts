import "server-only";

import { Prisma, TaskStatus, type Notification } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { Tx } from "@/lib/db/idempotency";
import {
  notifyTaskAssigned,
  notifyTaskCompletedByOther,
} from "@/lib/notifications/fan-out";

// Every mutation in this file writes a TaskActivity row in the same
// transaction — same contract as targets.ts.
//
// Read-only guards. Today a task's parent Target may still be attached
// to a v1 Plan whose date window has passed or whose archivedAt is set;
// we deliberately do NOT propagate that archived state down to tasks at
// this layer. Tasks live under a Target, and Target-level cadence/dates
// are the v2 source of truth. Once the v2 Target write path lands, the
// archive concept moves with it. Until then, the only thing we enforce
// here is "the parent target exists in this workspace".

const taskSelect = {
  id: true,
  targetId: true,
  workspaceId: true,
  title: true,
  notes: true,
  status: true,
  assigneeUserId: true,
  dueDate: true,
  dueTime: true,
  completedAt: true,
  carriedOverFrom: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
  assignee: { select: { id: true, name: true, email: true } },
  creator: { select: { id: true, name: true } },
} satisfies Prisma.TaskSelect;

export type TaskWithRelations = Prisma.TaskGetPayload<{
  select: typeof taskSelect;
}>;

export async function getTasksForTarget(
  workspaceId: string,
  targetId: string,
): Promise<TaskWithRelations[]> {
  return prisma.task.findMany({
    where: { workspaceId, targetId },
    select: taskSelect,
    orderBy: [{ createdAt: "asc" }],
  });
}

// Cross-target task list for the "My tasks" home view: every task in
// the workspace assigned to this user, with the parent target's title
// AND its team name joined so each row can show "<task> · in <target>
// · <team>". Cross-team my-tasks is the whole point of this view —
// the team name disambiguates when the same user has work in multiple
// teams. Includes done tasks; the UI buckets them separately.
const taskWithTargetSelect = {
  ...taskSelect,
  target: {
    select: {
      id: true,
      title: true,
      team: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.TaskSelect;

export type TaskWithTarget = Prisma.TaskGetPayload<{
  select: typeof taskWithTargetSelect;
}>;

export async function getTasksForUser(
  workspaceId: string,
  userId: string,
): Promise<TaskWithTarget[]> {
  return prisma.task.findMany({
    where: { workspaceId, assigneeUserId: userId },
    select: taskWithTargetSelect,
    // The UI re-sorts inside each bucket; this order is just a stable
    // default that puts the most-recently-created on top before the
    // client splits them by due-date.
    orderBy: [{ createdAt: "desc" }],
  });
}

export async function getTaskById(
  workspaceId: string,
  id: string,
): Promise<TaskWithRelations | null> {
  return prisma.task.findFirst({
    where: { id, workspaceId },
    select: taskSelect,
  });
}

export async function getTaskActivity(workspaceId: string, taskId: string) {
  return prisma.taskActivity.findMany({
    where: { workspaceId, taskId },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
  });
}

export type TaskMutationResult = {
  task: TaskWithRelations;
  notifications: Notification[];
};

// ─── create ──────────────────────────────────────────────────────────

export type CreateTaskParams = {
  workspaceId: string;
  userId: string;
  targetId: string;
  title: string;
  notes?: string | null;
  assigneeUserId?: string | null;
  dueDate?: Date | null;
  dueTime?: string | null;
};

export async function createTaskInTx(
  tx: Tx,
  params: CreateTaskParams,
): Promise<TaskMutationResult | null> {
  const { workspaceId, userId, targetId, ...rest } = params;

  // Confirm the parent target exists in this workspace.
  const target = await tx.target.findFirst({
    where: { id: targetId, workspaceId },
    select: { id: true, title: true },
  });
  if (!target) return null;

  // If assigning at create-time, the assignee must already be a member
  // of the workspace. Mirrors the assign-target guard.
  let assigneeName: string | null = null;
  if (rest.assigneeUserId) {
    const member = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: rest.assigneeUserId,
        },
      },
      include: { user: { select: { name: true } } },
    });
    if (!member) return null;
    assigneeName = member.user.name;
  }

  const task = await tx.task.create({
    data: {
      workspaceId,
      targetId,
      title: rest.title,
      notes: rest.notes ?? null,
      assigneeUserId: rest.assigneeUserId ?? null,
      dueDate: rest.dueDate ?? null,
      dueTime: rest.dueTime ?? null,
      createdBy: userId,
    },
    select: taskSelect,
  });

  await tx.taskActivity.create({
    data: {
      workspaceId,
      taskId: task.id,
      userId,
      action: "created",
      payload: {
        title: task.title,
        assigneeUserId: task.assigneeUserId,
        dueDate: task.dueDate ? task.dueDate.toISOString() : null,
        dueTime: task.dueTime,
      },
    },
  });

  // If the new task is assigned to someone other than its creator, notify.
  const notifications: Notification[] = [];
  if (task.assigneeUserId && task.assigneeUserId !== userId) {
    const actor = await tx.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });
    const n = await notifyTaskAssigned(tx, {
      workspaceId,
      taskId: task.id,
      targetId,
      taskTitle: task.title,
      actorUserId: userId,
      actorName: actor?.name ?? "Someone",
      recipientUserId: task.assigneeUserId,
    });
    if (n) notifications.push(n);
  }
  // Touch assigneeName so unused-var lint stays quiet when we surface
  // it in future logs; intentionally read into a local above for
  // future activity payload enrichment.
  void assigneeName;

  return { task, notifications };
}

// ─── update (title / notes / dueDate / dueTime) ──────────────────────

export type UpdateTaskParams = {
  workspaceId: string;
  userId: string;
  id: string;
  title?: string;
  notes?: string | null;
  dueDate?: Date | null;
  dueTime?: string | null;
};

export async function updateTaskInTx(
  tx: Tx,
  params: UpdateTaskParams,
): Promise<TaskWithRelations | null> {
  const { workspaceId, userId, id, ...patch } = params;

  const current = await tx.task.findFirst({
    where: { id, workspaceId },
    select: taskSelect,
  });
  if (!current) return null;

  const data: Prisma.TaskUpdateInput = {};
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
  if (patch.dueTime !== undefined && patch.dueTime !== current.dueTime) {
    data.dueTime = patch.dueTime;
    changed.dueTime = { from: current.dueTime, to: patch.dueTime };
  }

  if (Object.keys(changed).length === 0) {
    return current; // no-op
  }

  const updated = await tx.task.update({
    where: { id },
    data,
    select: taskSelect,
  });

  await tx.taskActivity.create({
    data: {
      workspaceId,
      taskId: id,
      userId,
      action:
        didNotesAdd && Object.keys(changed).length === 1
          ? "note_added"
          : "updated",
      payload: { changed } as Prisma.InputJsonValue,
    },
  });

  return updated;
}

// ─── status ──────────────────────────────────────────────────────────

export type UpdateTaskStatusParams = {
  workspaceId: string;
  userId: string;
  id: string;
  status: TaskStatus;
};

export async function updateTaskStatusInTx(
  tx: Tx,
  params: UpdateTaskStatusParams,
): Promise<TaskMutationResult | null> {
  const { workspaceId, userId, id, status } = params;

  const current = await tx.task.findFirst({
    where: { id, workspaceId },
    select: taskSelect,
  });
  if (!current) return null;
  if (current.status === status) {
    return { task: current, notifications: [] };
  }

  const completedAt =
    status === "done" ? current.completedAt ?? new Date() : null;

  const updated = await tx.task.update({
    where: { id },
    data: { status, completedAt },
    select: taskSelect,
  });

  await tx.taskActivity.create({
    data: {
      workspaceId,
      taskId: id,
      userId,
      action: "status_changed",
      payload: { from: current.status, to: status },
    },
  });

  // Notify the creator when someone else marks their task done.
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
    const n = await notifyTaskCompletedByOther(tx, {
      workspaceId,
      taskId: id,
      targetId: current.targetId,
      taskTitle: current.title,
      actorUserId: userId,
      actorName: actor?.name ?? "Someone",
      creatorUserId: current.createdBy,
    });
    if (n) notifications.push(n);
  }

  return { task: updated, notifications };
}

// ─── assign ──────────────────────────────────────────────────────────

export type AssignTaskParams = {
  workspaceId: string;
  userId: string;
  id: string;
  assigneeUserId: string | null;
};

export async function assignTaskInTx(
  tx: Tx,
  params: AssignTaskParams,
): Promise<TaskMutationResult | null> {
  const { workspaceId, userId, id, assigneeUserId } = params;

  const current = await tx.task.findFirst({
    where: { id, workspaceId },
    select: taskSelect,
  });
  if (!current) return null;
  if (current.assigneeUserId === assigneeUserId) {
    return { task: current, notifications: [] };
  }

  let newAssigneeName: string | null = null;
  if (assigneeUserId) {
    const member = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId: assigneeUserId },
      },
      include: { user: { select: { name: true } } },
    });
    if (!member) return null;
    newAssigneeName = member.user.name;
  }

  const updated = await tx.task.update({
    where: { id },
    data: { assigneeUserId },
    select: taskSelect,
  });

  await tx.taskActivity.create({
    data: {
      workspaceId,
      taskId: id,
      userId,
      action: "assigned",
      payload: {
        from: current.assigneeUserId,
        to: assigneeUserId,
        toName: newAssigneeName,
      },
    },
  });

  const notifications: Notification[] = [];
  if (assigneeUserId && assigneeUserId !== userId) {
    const actor = await tx.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });
    const n = await notifyTaskAssigned(tx, {
      workspaceId,
      taskId: id,
      targetId: current.targetId,
      taskTitle: current.title,
      actorUserId: userId,
      actorName: actor?.name ?? "Someone",
      recipientUserId: assigneeUserId,
    });
    if (n) notifications.push(n);
  }

  return { task: updated, notifications };
}

// ─── delete ──────────────────────────────────────────────────────────

export type DeleteTaskParams = {
  workspaceId: string;
  id: string;
};

export async function deleteTaskInTx(
  tx: Tx,
  params: DeleteTaskParams,
): Promise<boolean> {
  const { workspaceId, id } = params;
  const task = await tx.task.findFirst({
    where: { id, workspaceId },
    select: { id: true },
  });
  if (!task) return false;
  // Cascade in the schema removes TaskActivity rows automatically.
  const result = await tx.task.deleteMany({ where: { id, workspaceId } });
  if (result.count > 0) {
    await tx.tombstone.upsert({
      where: {
        workspaceId_entityType_entityId: {
          workspaceId,
          entityType: "task",
          entityId: id,
        },
      },
      create: { workspaceId, entityType: "task", entityId: id },
      update: { deletedAt: new Date() },
    });
  }
  return result.count > 0;
}
