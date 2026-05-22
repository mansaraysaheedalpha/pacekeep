import "server-only";

// Notification fan-out.
//
// The mutation-triggered helpers (assignment, completion) are invoked from
// inside lib/db/queries/targets.ts, sharing the Prisma transaction with the
// mutation itself. The cron-triggered helpers (due_soon, overdue) live here
// too and are called from the cron route.
//
// Each function:
//   1) skips itself if the actor would be the recipient,
//   2) reads the recipient's notification_preferences,
//   3) honours the per-kind preference,
//   4) inserts the row with ON CONFLICT semantics where applicable
//      (due_soon / overdue use partial unique indexes for dedupe; the
//      mutation-triggered kinds don't dedupe — each event is its own row).
//
// Return value: the array of inserted notification rows. Callers use these to
// fire push asynchronously after the transaction commits.

import {
  Prisma,
  type NotificationKind,
  type Notification,
  type PrismaClient,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

type TxClient = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

type Db = TxClient | typeof prisma;

// Read the preferences row, creating it on demand with defaults.
async function readPrefs(db: Db, userId: string) {
  return db.notificationPreferences.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
}

function prefEnabled(
  prefs: { [k: string]: unknown },
  kind: NotificationKind,
): boolean {
  switch (kind) {
    case "target_assigned":
      return Boolean(prefs.notifyTargetAssigned);
    case "target_due_soon":
      return Boolean(prefs.notifyTargetDueSoon);
    case "target_overdue":
      return Boolean(prefs.notifyTargetOverdue);
    case "target_completed_by_other":
      return Boolean(prefs.notifyTargetCompletedByOther);
    case "plan_activity":
      return Boolean(prefs.notifyPlanActivity);
  }
}

export async function notifyTargetAssigned(
  db: Db,
  params: {
    workspaceId: string;
    targetId: string;
    planId: string;
    targetTitle: string;
    actorUserId: string;
    actorName: string;
    recipientUserId: string;
  },
): Promise<Notification | null> {
  if (params.actorUserId === params.recipientUserId) return null;

  const prefs = await readPrefs(db, params.recipientUserId);
  if (!prefEnabled(prefs, "target_assigned")) return null;

  return db.notification.create({
    data: {
      workspaceId: params.workspaceId,
      userId: params.recipientUserId,
      kind: "target_assigned",
      targetId: params.targetId,
      planId: params.planId,
      actorUserId: params.actorUserId,
      payload: {
        targetTitle: params.targetTitle,
        actorName: params.actorName,
      } as Prisma.InputJsonValue,
    },
  });
}

export async function notifyTargetCompletedByOther(
  db: Db,
  params: {
    workspaceId: string;
    targetId: string;
    planId: string;
    targetTitle: string;
    actorUserId: string;
    actorName: string;
    creatorUserId: string;
  },
): Promise<Notification | null> {
  if (params.actorUserId === params.creatorUserId) return null;

  const prefs = await readPrefs(db, params.creatorUserId);
  if (!prefEnabled(prefs, "target_completed_by_other")) return null;

  return db.notification.create({
    data: {
      workspaceId: params.workspaceId,
      userId: params.creatorUserId,
      kind: "target_completed_by_other",
      targetId: params.targetId,
      planId: params.planId,
      actorUserId: params.actorUserId,
      payload: {
        targetTitle: params.targetTitle,
        actorName: params.actorName,
      } as Prisma.InputJsonValue,
    },
  });
}

// Errors we treat as "expected" for cron inserts:
//   P2002 — partial unique index collision (already notified today)
//   P2003 — foreign key violation (target or plan was deleted between the
//           cron's findMany and our create — fine to skip)
//   P2025 — record not found via a relation lookup (similar race)
const RACE_ERRORS = new Set(["P2002", "P2003", "P2025"]);

function isExpectedCronError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError &&
    RACE_ERRORS.has(err.code)
  );
}

// Cron-triggered. The partial unique index on (user_id, target_id) WHERE
// kind = 'target_due_soon' makes re-runs idempotent: duplicate inserts hit
// P2002 and we treat that as "already notified — nothing to do".
export async function notifyTargetDueSoon(params: {
  workspaceId: string;
  targetId: string;
  planId: string;
  targetTitle: string;
  ownerUserId: string;
}): Promise<Notification | null> {
  const prefs = await readPrefs(prisma, params.ownerUserId);
  if (!prefEnabled(prefs, "target_due_soon")) return null;
  try {
    return await prisma.notification.create({
      data: {
        workspaceId: params.workspaceId,
        userId: params.ownerUserId,
        kind: "target_due_soon",
        targetId: params.targetId,
        planId: params.planId,
        payload: {
          targetTitle: params.targetTitle,
        } as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    if (isExpectedCronError(err)) return null;
    throw err;
  }
}

export async function notifyTargetOverdue(params: {
  workspaceId: string;
  targetId: string;
  planId: string;
  targetTitle: string;
  ownerUserId: string;
}): Promise<Notification | null> {
  const prefs = await readPrefs(prisma, params.ownerUserId);
  if (!prefEnabled(prefs, "target_overdue")) return null;
  try {
    return await prisma.notification.create({
      data: {
        workspaceId: params.workspaceId,
        userId: params.ownerUserId,
        kind: "target_overdue",
        targetId: params.targetId,
        planId: params.planId,
        payload: {
          targetTitle: params.targetTitle,
        } as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    if (isExpectedCronError(err)) return null;
    throw err;
  }
}
