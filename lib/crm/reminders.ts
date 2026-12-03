import "server-only";

import { prisma } from "@/lib/db/prisma";
import { notifyLead } from "@/lib/notifications/fan-out";
import type { Notification } from "@prisma/client";

import { STALE_AFTER_DAYS } from "./constants";

const DAY_MS = 24 * 60 * 60 * 1000;

// Daily CRM reminders, run from the notifications cron:
//   • follow-up due — open leads whose next follow-up is today or past
//   • going cold    — open leads untouched for STALE_AFTER_DAYS, nagged
//                     at most once a week per lead
// Both go to the lead's owner, and only while the owner is still a
// member of the workspace.
export async function runLeadReminders(today: Date): Promise<{
  minted: Notification[];
  followUps: number;
  stale: number;
}> {
  const minted: Notification[] = [];
  const open = { notIn: ["won", "lost"] as ("won" | "lost")[] };

  const due = await prisma.lead.findMany({
    where: { stage: open, ownerId: { not: null }, nextFollowUpOn: { lte: today } },
    select: { id: true, workspaceId: true, ownerId: true, company: true, nextAction: true },
  });

  const staleCutoff = new Date(today.getTime() - STALE_AFTER_DAYS * DAY_MS);
  const stale = await prisma.lead.findMany({
    where: { stage: open, ownerId: { not: null }, updatedAt: { lt: staleCutoff } },
    select: {
      id: true,
      workspaceId: true,
      ownerId: true,
      company: true,
      nextAction: true,
      updatedAt: true,
    },
  });

  const memberCache = new Map<string, boolean>();
  async function isMember(workspaceId: string, userId: string) {
    const k = `${workspaceId}:${userId}`;
    if (!memberCache.has(k)) {
      const m = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } },
        select: { userId: true },
      });
      memberCache.set(k, Boolean(m));
    }
    return memberCache.get(k)!;
  }

  for (const l of due) {
    if (!l.ownerId || !(await isMember(l.workspaceId, l.ownerId))) continue;
    const n = await notifyLead({
      kind: "lead_follow_up_due",
      workspaceId: l.workspaceId,
      ownerUserId: l.ownerId,
      leadId: l.id,
      company: l.company,
      nextAction: l.nextAction,
    });
    if (n) minted.push(n);
  }

  const weekAgo = new Date(today.getTime() - 6 * DAY_MS);
  for (const l of stale) {
    if (!l.ownerId || !(await isMember(l.workspaceId, l.ownerId))) continue;
    const recent = await prisma.notification.findFirst({
      where: {
        userId: l.ownerId,
        kind: "lead_stale",
        createdAt: { gte: weekAgo },
        payload: { path: ["leadId"], equals: l.id },
      },
      select: { id: true },
    });
    if (recent) continue;
    const n = await notifyLead({
      kind: "lead_stale",
      workspaceId: l.workspaceId,
      ownerUserId: l.ownerId,
      leadId: l.id,
      company: l.company,
      nextAction: l.nextAction,
      daysIdle: Math.floor((today.getTime() - l.updatedAt.getTime()) / DAY_MS),
    });
    if (n) minted.push(n);
  }

  return { minted, followUps: due.length, stale: stale.length };
}

