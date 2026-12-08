import "server-only";

import { Prisma, type NotificationKind } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

// Inbox window: anything older than 30 days is hidden. Cleanup of the actual
// rows is a future concern; the index covers the query either way.
const INBOX_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const notificationInclude = {
  actor: { select: { id: true, name: true } },
  target: { select: { id: true, title: true } },
  task: { select: { id: true, title: true } },
  plan: { select: { id: true, name: true } },
} satisfies Prisma.NotificationInclude;

export type NotificationRow = Prisma.NotificationGetPayload<{
  include: typeof notificationInclude;
}>;

export async function listNotificationsForUser(params: {
  workspaceId: string;
  userId: string;
  limit?: number;
}): Promise<NotificationRow[]> {
  const limit = Math.min(params.limit ?? 50, 100);
  const cutoff = new Date(Date.now() - INBOX_WINDOW_MS);
  return prisma.notification.findMany({
    where: {
      workspaceId: params.workspaceId,
      userId: params.userId,
      createdAt: { gt: cutoff },
    },
    include: notificationInclude,
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}

export async function countUnreadForUser(params: {
  workspaceId: string;
  userId: string;
}): Promise<number> {
  return prisma.notification.count({
    where: {
      workspaceId: params.workspaceId,
      userId: params.userId,
      readAt: null,
    },
  });
}

// Mark-as-read verifies ownership via the where clause — a malicious client
// passing someone else's notification id will get count=0.
export async function markNotificationRead(params: {
  notificationId: string;
  userId: string;
}): Promise<boolean> {
  const r = await prisma.notification.updateMany({
    where: { id: params.notificationId, userId: params.userId, readAt: null },
    data: { readAt: new Date() },
  });
  return r.count > 0;
}

export async function markAllReadForUser(params: {
  workspaceId: string;
  userId: string;
}): Promise<number> {
  const r = await prisma.notification.updateMany({
    where: {
      workspaceId: params.workspaceId,
      userId: params.userId,
      readAt: null,
    },
    data: { readAt: new Date() },
  });
  return r.count;
}

// Get-or-create — a user has exactly one preferences row, created lazily.
export async function getOrCreatePreferences(userId: string) {
  return prisma.notificationPreferences.upsert({
    where: { userId },
    update: {},
    create: { userId },
  });
}

export type PreferencesPatch = Partial<{
  pushEnabled: boolean;
  notifyTargetAssigned: boolean;
  notifyTargetDueSoon: boolean;
  notifyTargetOverdue: boolean;
  notifyTargetCompletedByOther: boolean;
  notifyCreativeBriefStatus: boolean;
  notifyPlanActivity: boolean;
  notifyTeamDigest: boolean;
  notifyWorkspaceDigestRollup: boolean;
}>;

export async function updatePreferences(userId: string, patch: PreferencesPatch) {
  return prisma.notificationPreferences.upsert({
    where: { userId },
    create: { userId, ...patch },
    update: patch,
  });
}

// Web Push subscription storage. The shape is whatever PushSubscription.toJSON()
// returns — we don't introspect it here.
export async function setPushSubscription(
  userId: string,
  subscription: unknown,
) {
  return prisma.notificationPreferences.upsert({
    where: { userId },
    create: {
      userId,
      pushSubscription: subscription as Prisma.InputJsonValue,
      pushSubscriptionUpdatedAt: new Date(),
    },
    update: {
      pushSubscription: subscription as Prisma.InputJsonValue,
      pushSubscriptionUpdatedAt: new Date(),
    },
  });
}

export async function clearPushSubscription(userId: string) {
  await prisma.notificationPreferences
    .update({
      where: { userId },
      data: {
        pushSubscription: Prisma.JsonNull,
        pushSubscriptionUpdatedAt: new Date(),
      },
    })
    .catch((err) => {
      // P2025 = row not found — equivalent to "no subscription to clear".
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2025"
      ) {
        return;
      }
      throw err;
    });
}

// findTargetsDueOn / findTargetsOverdue were dropped along with
// Target.ownerUserId and Target.dueDate. Per-target notifications no
// longer have a target owner to send to; the team digest covers
// target-level state and tasks have their own per-assignee due/overdue.

// v2 cron candidates: tasks (the leaf execution unit). Per-(user, task)
// partial unique indexes give dedupe at the DB level, see migration
// 20260525040000.
// Multi-assignee (migration 20260530000000): pull the join in the
// include so the cron loop can iterate per-recipient.
// `assignees: { some: {} }` skips entirely-unassigned tasks at the SQL
// layer — the cron has nobody to notify for those.
export async function findTasksDueOn(date: Date) {
  return prisma.task.findMany({
    where: {
      dueDate: { equals: date },
      status: { not: "done" },
      assignees: { some: {} },
    },
    include: {
      assignees: { select: { userId: true } },
      target: { select: { id: true, title: true } },
    },
  });
}

export async function findTasksOverdue(before: Date) {
  return prisma.task.findMany({
    where: {
      dueDate: { lt: before },
      status: { not: "done" },
      assignees: { some: {} },
    },
    include: {
      assignees: { select: { userId: true } },
      target: { select: { id: true, title: true } },
    },
  });
}

// True if userId is a member of workspaceId. Used by the cron to filter out
// targets owned by ex-members.
export async function isMemberOfWorkspace(params: {
  workspaceId: string;
  userId: string;
}): Promise<boolean> {
  const row = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId: params.workspaceId,
        userId: params.userId,
      },
    },
    select: { workspaceId: true },
  });
  return row !== null;
}

export type { NotificationKind };
