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
    case "task_assigned":
      // Task and target assignment share a preference toggle until a
      // real user asks for them to split. Same below for the other
      // task_* counterparts. See 20260525020000 migration notes.
      return Boolean(prefs.notifyTargetAssigned);
    case "target_due_soon":
    case "task_due_soon":
      return Boolean(prefs.notifyTargetDueSoon);
    case "target_overdue":
    case "task_overdue":
      return Boolean(prefs.notifyTargetOverdue);
    case "target_completed_by_other":
    case "task_completed_by_other":
      return Boolean(prefs.notifyTargetCompletedByOther);
    case "creative_brief_status":
       return Boolean(prefs.notifyCreativeBriefStatus);
     case "plan_activity":
      return Boolean(prefs.notifyPlanActivity);
    case "team_digest":
      return Boolean(prefs.notifyTeamDigest);
    case "workspace_digest_rollup":
      return Boolean(prefs.notifyWorkspaceDigestRollup);
    // CRM reminders share the due-soon / overdue toggles.
    case "lead_follow_up_due":
      return Boolean(prefs.notifyTargetDueSoon);
    case "lead_stale":
      return Boolean(prefs.notifyTargetOverdue);
    // Messages from management always reach people.
    case "announcement":
      return true;
    // New website enquiries share the assignment toggle.
    case "website_enquiry":
      return Boolean(prefs.notifyTargetAssigned);
    // The user's own AI job finished: they asked for it, always deliver.
    case "ai_job_done":
      return true;
  }
}

// notifyTargetAssigned was dropped along with Target.ownerUserId.
// Task assignment still uses notifyTaskAssigned below.

export async function notifyTargetCompletedByOther(
  db: Db,
  params: {
    workspaceId: string;
    targetId: string;
    planId: string | null;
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

// Task-scoped mutation fan-out. Mirrors the target_* helpers above —
// same skip-self / prefs-check / single insert pattern. The task id
// now rides on the dedicated FK column (notifications.task_id) added
// in migration 20260525040000; the parent target id is recorded on
// targetId so existing inbox queries that join by target keep working.

export async function notifyTaskAssigned(
  db: Db,
  params: {
    workspaceId: string;
    taskId: string;
    targetId: string;
    taskTitle: string;
    actorUserId: string;
    actorName: string;
    recipientUserId: string;
  },
): Promise<Notification | null> {
  if (params.actorUserId === params.recipientUserId) return null;

  const prefs = await readPrefs(db, params.recipientUserId);
  if (!prefEnabled(prefs, "task_assigned")) return null;

  return db.notification.create({
    data: {
      workspaceId: params.workspaceId,
      userId: params.recipientUserId,
      kind: "task_assigned",
      targetId: params.targetId,
      taskId: params.taskId,
      actorUserId: params.actorUserId,
      payload: {
        taskTitle: params.taskTitle,
        actorName: params.actorName,
      } as Prisma.InputJsonValue,
    },
  });
}

export async function notifyTaskCompletedByOther(
  db: Db,
  params: {
    workspaceId: string;
    taskId: string;
    targetId: string;
    taskTitle: string;
    actorUserId: string;
    actorName: string;
    creatorUserId: string;
  },
): Promise<Notification | null> {
  if (params.actorUserId === params.creatorUserId) return null;

  const prefs = await readPrefs(db, params.creatorUserId);
  if (!prefEnabled(prefs, "task_completed_by_other")) return null;

  return db.notification.create({
    data: {
      workspaceId: params.workspaceId,
      userId: params.creatorUserId,
      kind: "task_completed_by_other",
      targetId: params.targetId,
      taskId: params.taskId,
      actorUserId: params.actorUserId,
      payload: {
        taskTitle: params.taskTitle,
        actorName: params.actorName,
      } as Prisma.InputJsonValue,
    },
  });
}

// Cron-triggered task notifications. Same shape as the target
// counterparts above: a partial unique index on (user_id, task_id)
// WHERE kind = 'task_due_soon' / 'task_overdue' enforces per-day dedupe
// at the DB level, so re-runs of the cron on the same day hit P2002
// and we treat that as "already notified — skip".

export async function notifyTaskDueSoon(params: {
  workspaceId: string;
  taskId: string;
  targetId: string;
  taskTitle: string;
  assigneeUserId: string;
}): Promise<Notification | null> {
  const prefs = await readPrefs(prisma, params.assigneeUserId);
  if (!prefEnabled(prefs, "task_due_soon")) return null;
  try {
    return await prisma.notification.create({
      data: {
        workspaceId: params.workspaceId,
        userId: params.assigneeUserId,
        kind: "task_due_soon",
        targetId: params.targetId,
        taskId: params.taskId,
        payload: {
          taskTitle: params.taskTitle,
        } as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    if (isExpectedCronError(err)) return null;
    throw err;
  }
}

export async function notifyTaskOverdue(params: {
  workspaceId: string;
  taskId: string;
  targetId: string;
  taskTitle: string;
  assigneeUserId: string;
}): Promise<Notification | null> {
  const prefs = await readPrefs(prisma, params.assigneeUserId);
  if (!prefEnabled(prefs, "task_overdue")) return null;
  try {
    return await prisma.notification.create({
      data: {
        workspaceId: params.workspaceId,
        userId: params.assigneeUserId,
        kind: "task_overdue",
        targetId: params.targetId,
        taskId: params.taskId,
        payload: {
          taskTitle: params.taskTitle,
        } as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    if (isExpectedCronError(err)) return null;
    throw err;
  }
}

// Cron-triggered weekly team digest. The structured digest data
// (counts, blocked/overdue items, stalled owners, per-target
// progress) rides on `payload`. The inbox and push helpers read
// payload.teamName / .completedCount / etc. for rendering. One row
// per (recipient, team) per cron run — no DB-level dedupe yet
// because the cron is weekly and we expect at most one mint per
// recipient per week. If the cron is invoked twice in the same week
// it WILL produce duplicates; tighten with a (user_id, kind = digest,
// date(created_at)) partial unique index when that becomes a real
// concern.
export async function notifyTeamDigest(params: {
  workspaceId: string;
  teamId: string;
  recipientUserId: string;
  payload: Record<string, unknown>;
}): Promise<Notification | null> {
  const prefs = await readPrefs(prisma, params.recipientUserId);
  if (!prefEnabled(prefs, "team_digest")) return null;
  return prisma.notification.create({
    data: {
      workspaceId: params.workspaceId,
      userId: params.recipientUserId,
      kind: "team_digest",
      payload: params.payload as Prisma.InputJsonValue,
    },
  });
}

// Workspace-admin rollup: bundles every team's digest in the workspace
// into one notification. Opt-in (default false on the pref). Same cron
// run as the per-team digest; this lands after every team has been
// processed and the digest data is available per workspace.
export async function notifyWorkspaceDigestRollup(params: {
  workspaceId: string;
  recipientUserId: string;
  payload: Record<string, unknown>;
}): Promise<Notification | null> {
  const prefs = await readPrefs(prisma, params.recipientUserId);
  if (!prefEnabled(prefs, "workspace_digest_rollup")) return null;
  return prisma.notification.create({
    data: {
      workspaceId: params.workspaceId,
      userId: params.recipientUserId,
      kind: "workspace_digest_rollup",
      payload: params.payload as Prisma.InputJsonValue,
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

// notifyTargetDueSoon / notifyTargetOverdue were dropped: targets no
// longer have an owner to ping. Task-level due/overdue notifications
// (per-assignee) and the weekly team digest cover the same ground.

// CRM: daily reminder to a lead's owner. Deduped per (user, kind,
// lead, day) by the notifications_dedupe_lead_reminders index, so a
// retried cron run is a no-op.
export async function notifyLead(params: {
  kind: "lead_follow_up_due" | "lead_stale";
  workspaceId: string;
  ownerUserId: string;
  leadId: string;
  company: string;
  nextAction: string | null;
  daysIdle?: number;
}): Promise<Notification | null> {
  const prefs = await readPrefs(prisma, params.ownerUserId);
  if (!prefEnabled(prefs, params.kind)) return null;
  try {
    return await prisma.notification.create({
      data: {
        workspaceId: params.workspaceId,
        userId: params.ownerUserId,
        kind: params.kind,
        payload: {
          leadId: params.leadId,
          company: params.company,
          nextAction: params.nextAction,
          daysIdle: params.daysIdle ?? null,
        } as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    if (isExpectedCronError(err)) return null;
    throw err;
  }
}
