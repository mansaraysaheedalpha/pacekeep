"use server";

import { revalidatePath } from "next/cache";
import type { Notification } from "@prisma/client";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { createTargetInTx } from "@/lib/db/queries/targets";
import { createTaskInTx } from "@/lib/db/queries/tasks";
import { dispatchPushForNotifications } from "@/lib/notifications/push";
import { startProjectSchema, type StartProjectInput } from "@/lib/crm/schemas";

const DAY_MS = 24 * 60 * 60 * 1000;

// Won deal → delivery project: creates a target under the chosen team
// (dated start → start + duration) with starter tasks, links it back
// to the lead, and logs it on the lead's timeline.
export async function startProjectFromLeadAction(
  raw: StartProjectInput,
): Promise<{ ok: true; data: { targetId: string } } | { ok: false; error: string }> {
  const session = await getCurrentSession();
  const parsed = startProjectSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const d = parsed.data;

  const lead = await prisma.lead.findFirst({
    where: { id: d.leadId, workspaceId: session.workspaceId },
    select: { id: true, company: true, stage: true, projectTargetId: true, notes: true },
  });
  if (!lead) return { ok: false, error: "Lead not found." };
  if (lead.stage !== "won") return { ok: false, error: "Mark the deal as won first." };
  if (lead.projectTargetId) return { ok: false, error: "A project already exists for this deal." };

  const startsOn = new Date(`${d.startsOn}T00:00:00.000Z`);
  // "30 days" from 4 Dec ends on 3 Jan: day N is startsOn + N days, so the
  // last starter task (day 30) lands on the end date instead of a day short.
  const endsOn = new Date(startsOn.getTime() + d.durationDays * DAY_MS);

  const notifications: Notification[] = [];
  const targetId = await prisma.$transaction(
    async (tx) => {
      const target = await createTargetInTx(tx, {
        workspaceId: session.workspaceId,
        userId: session.userId,
        teamId: d.teamId,
        cadence: d.durationDays <= 7 ? "week" : d.durationDays <= 31 ? "month" : "quarter",
        startsOn,
        endsOn,
        title: d.title,
        notes: lead.notes ? `Client requirements (from CRM):\n${lead.notes}` : null,
      });
      if (!target) throw new Error("TEAM_NOT_FOUND");

      for (const t of d.tasks) {
        const res = await createTaskInTx(tx, {
          workspaceId: session.workspaceId,
          userId: session.userId,
          targetId: target.id,
          title: t.title,
          assigneeUserIds: d.assigneeUserIds,
          dueDate: new Date(Math.min(startsOn.getTime() + t.dayOffset * DAY_MS, endsOn.getTime())),
        });
        if (res) notifications.push(...res.notifications);
      }

      await tx.lead.update({ where: { id: lead.id }, data: { projectTargetId: target.id } });
      await tx.leadActivity.create({
        data: {
          leadId: lead.id,
          workspaceId: session.workspaceId,
          userId: session.userId,
          kind: "project_started",
          body: `Delivery project “${d.title}” created with ${d.tasks.length} tasks.`,
          payload: { targetId: target.id },
        },
      });
      return target.id;
    },
    { timeout: 20_000 },
  ).catch((err: unknown) => {
    if (err instanceof Error && err.message === "TEAM_NOT_FOUND") return null;
    throw err;
  });

  if (!targetId) return { ok: false, error: "That team wasn't found or is archived." };

  void dispatchPushForNotifications(notifications);
  revalidatePath(`/crm/${lead.id}`);
  revalidatePath("/projects");
  revalidatePath("/progress");
  return { ok: true, data: { targetId } };
}
