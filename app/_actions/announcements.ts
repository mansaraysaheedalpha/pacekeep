"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Notification, Prisma } from "@prisma/client";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { isTeamAdmin } from "@/lib/db/queries/teams";
import { dispatchPushForNotifications } from "@/lib/notifications/push";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const DAY_MS = 24 * 60 * 60 * 1000;

const createSchema = z.object({
  body: z.string().trim().min(1, "Write a message.").max(500, "Keep it under 500 characters."),
  teamId: z.string().trim().optional().transform((v) => (v ? v : null)),
  pinned: z.boolean().optional().default(false),
  expiresInDays: z.number().int().min(1).max(90).nullable().optional(),
});

export type CreateAnnouncementInput = z.input<typeof createSchema>;

// Workspace admins post to everyone or any team; team admins post to
// their own team. Recipients get an in-app notification and a push.
export async function createAnnouncementAction(raw: CreateAnnouncementInput): Promise<Result<{ id: string }>> {
  const session = await getCurrentSession();
  const parsed = createSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the message." };
  const d = parsed.data;

  if (d.teamId) {
    const team = await prisma.team.findFirst({
      where: { id: d.teamId, workspaceId: session.workspaceId },
      select: { id: true },
    });
    if (!team) return { ok: false, error: "Team not found." };
    const allowed =
      session.role === "admin" ||
      (await isTeamAdmin(prisma, { workspaceId: session.workspaceId, teamId: d.teamId, userId: session.userId }));
    if (!allowed) return { ok: false, error: "Only admins of this team can post to it." };
  } else if (session.role !== "admin") {
    return { ok: false, error: "Only workspace admins can post to everyone." };
  }

  const author = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } });

  const notifications: Notification[] = [];
  const id = await prisma.$transaction(async (tx) => {
    const a = await tx.announcement.create({
      data: {
        workspaceId: session.workspaceId,
        teamId: d.teamId,
        authorId: session.userId,
        body: d.body,
        pinned: d.pinned,
        expiresAt: d.expiresInDays ? new Date(Date.now() + d.expiresInDays * DAY_MS) : null,
      },
      select: { id: true },
    });

    const recipients = d.teamId
      ? await tx.teamMember.findMany({
          where: { teamId: d.teamId, workspaceId: session.workspaceId, userId: { not: session.userId } },
          select: { userId: true },
        })
      : await tx.workspaceMember.findMany({
          where: { workspaceId: session.workspaceId, userId: { not: session.userId } },
          select: { userId: true },
        });

    for (const r of recipients) {
      notifications.push(
        await tx.notification.create({
          data: {
            workspaceId: session.workspaceId,
            userId: r.userId,
            kind: "announcement",
            actorUserId: session.userId,
            payload: {
              announcementId: a.id,
              body: d.body,
              authorName: author?.name ?? null,
            } as Prisma.InputJsonValue,
          },
        }),
      );
    }
    return a.id;
  });

  void dispatchPushForNotifications(notifications);
  revalidatePath("/");
  return { ok: true, data: { id } };
}

// The author or a workspace admin can remove an announcement.
export async function deleteAnnouncementAction(raw: { id: string }): Promise<Result<null>> {
  const session = await getCurrentSession();
  const a = await prisma.announcement.findFirst({
    where: { id: String(raw?.id ?? ""), workspaceId: session.workspaceId },
    select: { id: true, authorId: true },
  });
  if (!a) return { ok: false, error: "Announcement not found." };
  if (session.role !== "admin" && a.authorId !== session.userId) {
    return { ok: false, error: "Only the author or an admin can remove this." };
  }
  await prisma.announcement.delete({ where: { id: a.id } });
  revalidatePath("/");
  return { ok: true, data: null };
}
