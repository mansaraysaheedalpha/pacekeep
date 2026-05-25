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

// For the cron route. Returns candidates; the cron itself filters out
// any whose owner has since left the workspace (we can't express that
// join in a single Prisma `where` without a correlated subquery).
//
// "Archived" exclusion is now an OR so v2 targets (planId = null) are
// not silently skipped: include either a plan-less v2 target or a v1
// target whose plan is still active. Cadence-aware read-only state
// for v2 targets will land separately.
const ACTIVE_PLAN_OR_NO_PLAN = {
  OR: [{ planId: null }, { plan: { archivedAt: null } }],
} satisfies Prisma.TargetWhereInput;

export async function findTargetsDueOn(date: Date) {
  // Date-only comparison — the target.dueDate column is @db.Date.
  return prisma.target.findMany({
    where: {
      dueDate: { equals: date },
      status: { not: "done" },
      ownerUserId: { not: null },
      ...ACTIVE_PLAN_OR_NO_PLAN,
    },
    include: {
      owner: { select: { id: true, name: true } },
      plan: { select: { id: true, name: true } },
    },
  });
}

export async function findTargetsOverdue(before: Date) {
  return prisma.target.findMany({
    where: {
      dueDate: { lt: before },
      status: { not: "done" },
      ownerUserId: { not: null },
      ...ACTIVE_PLAN_OR_NO_PLAN,
    },
    include: {
      owner: { select: { id: true, name: true } },
      plan: { select: { id: true, name: true } },
    },
  });
}

// v2 cron candidates: tasks (the leaf execution unit). Mirrors the
// target helpers above — same dedupe contract enforced by partial
// unique indexes at the DB level, see migration 20260525040000.
export async function findTasksDueOn(date: Date) {
  return prisma.task.findMany({
    where: {
      dueDate: { equals: date },
      status: { not: "done" },
      assigneeUserId: { not: null },
    },
    include: {
      assignee: { select: { id: true, name: true } },
      target: { select: { id: true, title: true } },
    },
  });
}

export async function findTasksOverdue(before: Date) {
  return prisma.task.findMany({
    where: {
      dueDate: { lt: before },
      status: { not: "done" },
      assigneeUserId: { not: null },
    },
    include: {
      assignee: { select: { id: true, name: true } },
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
