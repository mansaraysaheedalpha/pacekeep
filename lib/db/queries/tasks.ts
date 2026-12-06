import "server-only";

import { Prisma, TaskStatus, type Notification } from "@prisma/client";
import { blockedReasonFor } from "@/lib/tasks/blocked";
import { prisma } from "@/lib/db/prisma";
import type { Tx } from "@/lib/db/idempotency";
import {
  notifyTaskAssigned,
  notifyTaskCompletedByOther,
} from "@/lib/notifications/fan-out";

// Every mutation in this file writes a TaskActivity row in the same
// transaction — same contract as targets.ts.
//
// Multi-assignee (migration 20260530000000): assignees live in the
// task_assignees join table. The select below pulls the join with the
// user's id+name so a single read returns everything the UI needs to
// render stacked avatars without a second round-trip.

const taskSelect = {
  id: true,
  targetId: true,
  workspaceId: true,
  title: true,
  notes: true,
  status: true,
  dueDate: true,
  dueTime: true,
  completedAt: true,
  blockedReason: true,
  carriedOverFrom: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
  assignees: {
    select: {
      userId: true,
      assignedAt: true,
      user: { select: { id: true, name: true, email: true } },
    },
    orderBy: { assignedAt: "asc" },
  },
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
// the workspace where the user appears in the assignees join, with
// the parent target's title AND its team name so each row can show
// "<task> · in <target> · <team>". Cross-team my-tasks is the whole
// point of this view — the team name disambiguates when the same
// user has work in multiple teams. Includes done tasks; the UI
// buckets them separately.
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
    where: {
      workspaceId,
      assignees: { some: { userId } },
    },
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

// ─── helpers ─────────────────────────────────────────────────────────

// Confirm every supplied user id is a workspace member. Returns the
// in-workspace subset along with their names so callers can fan out
// notifications + log richer activity. Out-of-workspace ids are
// silently dropped — the action layer treats that as a partial
// success rather than a hard error, since the most likely cause is
// a stale client picking an ex-member.
async function resolveWorkspaceMembers(
  tx: Tx,
  workspaceId: string,
  userIds: string[],
): Promise<Array<{ userId: string; name: string }>> {
  if (userIds.length === 0) return [];
  const rows = await tx.workspaceMember.findMany({
    where: { workspaceId, userId: { in: userIds } },
    select: { userId: true, user: { select: { name: true } } },
  });
  return rows.map((r) => ({ userId: r.userId, name: r.user.name }));
}

// ─── create ──────────────────────────────────────────────────────────

export type CreateTaskParams = {
  workspaceId: string;
  userId: string;
  targetId: string;
  title: string;
  notes?: string | null;
  // Multi-assignee. Empty array → unassigned. The action layer dedupes
  // and caps the size before calling this.
  assigneeUserIds?: string[];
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

  // Resolve the requested assignees → workspace members. Silently
  // drop any that aren't members rather than failing the whole
  // create — likely cause is a stale client.
  const requested = rest.assigneeUserIds ?? [];
  const resolved = await resolveWorkspaceMembers(tx, workspaceId, requested);

  const task = await tx.task.create({
    data: {
      workspaceId,
      targetId,
      title: rest.title,
      notes: rest.notes ?? null,
      dueDate: rest.dueDate ?? null,
      dueTime: rest.dueTime ?? null,
      createdBy: userId,
      assignees: {
        create: resolved.map((m) => ({
          workspaceId,
          userId: m.userId,
          assignedBy: userId,
        })),
      },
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
        assignees: resolved.map((r) => ({ userId: r.userId, name: r.name })),
        dueDate: task.dueDate ? task.dueDate.toISOString() : null,
        dueTime: task.dueTime,
      },
    },
  });

  // Fan out task_assigned to every newly-added assignee except the
  // actor themselves. Each notify call is independent — one failed
  // recipient doesn't poison the rest, but a thrown error bubbles up
  // and rolls back the whole tx.
  const notifications: Notification[] = [];
  for (const m of resolved) {
    if (m.userId === userId) continue;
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
      recipientUserId: m.userId,
    });
    if (n) notifications.push(n);
  }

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
  blockedReason?: string | null;
};

export async function updateTaskStatusInTx(
  tx: Tx,
  params: UpdateTaskStatusParams,
): Promise<TaskMutationResult | null> {
  const { workspaceId, userId, id, status } = params;
  const blockedReason = blockedReasonFor(status, params.blockedReason);

  const current = await tx.task.findFirst({
    where: { id, workspaceId },
    select: taskSelect,
  });
  if (!current) return null;
  if (current.status === status) {
    // Re-marking Blocked with a new reason just updates the reason.
    if (status === "blocked" && blockedReason && blockedReason !== current.blockedReason) {
      const task = await tx.task.update({ where: { id }, data: { blockedReason }, select: taskSelect });
      return { task, notifications: [] };
    }
    return { task: current, notifications: [] };
  }

  const completedAt =
    status === "done" ? current.completedAt ?? new Date() : null;

  const updated = await tx.task.update({
    where: { id },
    data: { status, completedAt, blockedReason },
    select: taskSelect,
  });

  await tx.taskActivity.create({
    data: {
      workspaceId,
      taskId: id,
      userId,
      action: "status_changed",
      payload: { from: current.status, to: status, ...(blockedReason ? { reason: blockedReason } : {}) },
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

// ─── set assignees (multi) ───────────────────────────────────────────
//
// Replaces the v1 singular assignTaskInTx. Caller sends the FULL
// desired set of assignee userIds; we compute the delta against what's
// currently in the join table and apply it (delete removed, insert
// added). Identical sets are a no-op.

export type SetTaskAssigneesParams = {
  workspaceId: string;
  userId: string;
  id: string;
  assigneeUserIds: string[];
};

export async function setTaskAssigneesInTx(
  tx: Tx,
  params: SetTaskAssigneesParams,
): Promise<TaskMutationResult | null> {
  const { workspaceId, userId, id, assigneeUserIds } = params;

  const current = await tx.task.findFirst({
    where: { id, workspaceId },
    select: taskSelect,
  });
  if (!current) return null;

  // Resolve the desired set against actual workspace members. Stray
  // ids are silently dropped — same policy as createTaskInTx.
  const resolved = await resolveWorkspaceMembers(
    tx,
    workspaceId,
    assigneeUserIds,
  );
  const desired = new Set(resolved.map((r) => r.userId));
  const existing = new Set(current.assignees.map((a) => a.userId));

  // Compute the delta.
  const toAdd = resolved.filter((r) => !existing.has(r.userId));
  const removedUserIds = current.assignees
    .filter((a) => !desired.has(a.userId))
    .map((a) => ({ userId: a.userId, name: a.user.name }));

  if (toAdd.length === 0 && removedUserIds.length === 0) {
    return { task: current, notifications: [] };
  }

  // Apply the delta in two cheap statements.
  if (removedUserIds.length > 0) {
    await tx.taskAssignee.deleteMany({
      where: {
        taskId: id,
        userId: { in: removedUserIds.map((r) => r.userId) },
      },
    });
  }
  if (toAdd.length > 0) {
    await tx.taskAssignee.createMany({
      data: toAdd.map((r) => ({
        taskId: id,
        workspaceId,
        userId: r.userId,
        assignedBy: userId,
      })),
      skipDuplicates: true,
    });
  }

  // Bump the task's updatedAt so list views reorder + L3 sees a change.
  // Doing it inside a no-op data update keeps prisma happy with a
  // single round-trip and a returned task we can reselect.
  const updated = await tx.task.update({
    where: { id },
    data: { updatedAt: new Date() },
    select: taskSelect,
  });

  await tx.taskActivity.create({
    data: {
      workspaceId,
      taskId: id,
      userId,
      action: "assigned",
      payload: {
        added: toAdd.map((r) => ({ userId: r.userId, name: r.name })),
        removed: removedUserIds,
      },
    },
  });

  // Fan out task_assigned to every newly-added assignee except the
  // actor. Removals are silent — no "you were unassigned" notification
  // for now; the recipient sees the change next time they look at
  // their list.
  const notifications: Notification[] = [];
  for (const m of toAdd) {
    if (m.userId === userId) continue;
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
      recipientUserId: m.userId,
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
  // Cascade in the schema removes TaskActivity + TaskAssignee rows
  // automatically.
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
