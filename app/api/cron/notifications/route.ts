// Vercel Cron entry point. Runs daily — see vercel.json.
//
// Auth: Vercel sends `Authorization: Bearer <CRON_SECRET>` when invoking the
// route. We compare in constant time to defeat timing oracles.

import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "crypto";

import { todayUtc } from "@/lib/date";
import {
  findTasksDueOn,
  findTasksOverdue,
  isMemberOfWorkspace,
} from "@/lib/db/queries/notifications";
import {
  notifyTaskDueSoon,
  notifyTaskOverdue,
} from "@/lib/notifications/fan-out";
import { dispatchPushForNotifications } from "@/lib/notifications/push";
import { runLeadReminders } from "@/lib/crm/reminders";

export const runtime = "nodejs";

function timingSafeEqualStrings(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

function authorized(req: NextRequest): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false; // Refuse if not configured — fail closed.
  const header = req.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  return timingSafeEqualStrings(header.slice(prefix.length), expected);
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const now = new Date();
  const today = todayUtc(now);
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);

  // v2: targets no longer have an individual owner, so per-target
  // due-soon / overdue notifications were dropped. The weekly
  // team-digest still surfaces target-level state; intra-window
  // accountability lives on tasks (each has an assignee + dueDate).
  const [tasksDueTomorrow, tasksOverdue] = await Promise.all([
    findTasksDueOn(tomorrow),
    findTasksOverdue(today),
  ]);

  const minted = [];
  let skippedExMember = 0;

  // v2 leaves — tasks. Multi-assignee: fan out once per assignee per
  // task. The per-(user, task) partial unique indexes give us free
  // dedupe when the cron is retried within the same day OR when a
  // single user appears multiple times for the same task (shouldn't
  // happen because TaskAssignee's PK enforces (taskId, userId)
  // uniqueness, but defensive).
  for (const t of tasksDueTomorrow) {
    for (const a of t.assignees) {
      const stillMember = await isMemberOfWorkspace({
        workspaceId: t.workspaceId,
        userId: a.userId,
      });
      if (!stillMember) {
        skippedExMember++;
        continue;
      }
      const n = await notifyTaskDueSoon({
        workspaceId: t.workspaceId,
        taskId: t.id,
        targetId: t.targetId,
        taskTitle: t.title,
        assigneeUserId: a.userId,
      });
      if (n) minted.push(n);
    }
  }

  for (const t of tasksOverdue) {
    for (const a of t.assignees) {
      const stillMember = await isMemberOfWorkspace({
        workspaceId: t.workspaceId,
        userId: a.userId,
      });
      if (!stillMember) {
        skippedExMember++;
        continue;
      }
      const n = await notifyTaskOverdue({
        workspaceId: t.workspaceId,
        taskId: t.id,
        targetId: t.targetId,
        taskTitle: t.title,
        assigneeUserId: a.userId,
      });
      if (n) minted.push(n);
    }
  }

  // CRM: follow-ups due today and leads going cold → lead owner.
  const leads = await runLeadReminders(today);
  minted.push(...leads.minted);

  // Push fan-out is fire-and-forget but we await the dispatch so the
  // cron doesn't return before the network calls start (Vercel's
  // serverless can freeze background work after the response).
  await dispatchPushForNotifications(minted);

  return NextResponse.json({
    ok: true,
    scanned: {
      tasksDueTomorrow: tasksDueTomorrow.length,
      tasksOverdue: tasksOverdue.length,
      leadFollowUpsDue: leads.followUps,
      leadsStale: leads.stale,
    },
    minted: minted.length,
    skippedExMember,
  });
}
