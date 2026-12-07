import { canManageAllTasksOnTarget } from "@/lib/tasks/can-manage";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getPlanById, isPlanReadOnly } from "@/lib/db/queries/plans";
import {
  getTargetActivity,
  getTargetById,
  getWorkspaceMembers,
} from "@/lib/db/queries/targets";
import { getTasksForTarget } from "@/lib/db/queries/tasks";
import { countUnreadForUser } from "@/lib/db/queries/notifications";
import { TargetDetailScreen } from "@/components/target-detail/target-detail-screen";
import { toClientTarget } from "@/components/current-plan/types";
import type { ClientTask } from "@/components/target-detail/types";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const session = await getOptionalSession();
  if (!session) return { title: "Project" };
  const { id } = await params;
  const target = await getTargetById(session.workspaceId, id);
  if (!target) return { title: "Project" };
  // Truncate so the title bar doesn't get unwieldy.
  const t = target.title.length > 50 ? `${target.title.slice(0, 47)}…` : target.title;
  return { title: t };
}

export default async function TargetDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");

  const { id } = await params;

  // getTargetById filters by workspaceId — so a target ID from another
  // workspace returns null, which we convert into a 404. Critical for
  // multi-tenant isolation: the URL alone never leaks data.
  const target = await getTargetById(session.workspaceId, id);
  if (!target) notFound();

  const [workspace, activity, members, plan, unreadCount, tasks, team] =
    await Promise.all([
      prisma.workspace.findUnique({
        where: { id: session.workspaceId },
        select: { name: true },
      }),
      getTargetActivity(session.workspaceId, target.id),
      getWorkspaceMembers(session.workspaceId),
      // v2 targets have no plan — skip the lookup and let `plan` stay
      // null. The read-only state derives from the plan when present;
      // v2 targets are always writable until cadence-aware locking lands.
      target.planId
        ? getPlanById(session.workspaceId, target.planId)
        : Promise.resolve(null),
      countUnreadForUser({
        workspaceId: session.workspaceId,
        userId: session.userId,
      }),
      getTasksForTarget(session.workspaceId, target.id),
      // Surface the target's team on the detail page since it's now the
      // unit of ownership. Legacy v1 targets without a teamId render as
      // "No team".
      target.teamId
        ? prisma.team.findFirst({
            where: { id: target.teamId, workspaceId: session.workspaceId },
            select: { name: true },
          })
        : Promise.resolve(null),
    ]);

  if (!workspace) redirect("/signin");
  const readOnly = plan ? isPlanReadOnly(plan) : false;
  const canManageAllTasks = await canManageAllTasksOnTarget(
    session,
    target.teamId,
  );

  return (
    <TargetDetailScreen
      workspaceName={workspace.name}
      initialTarget={toClientTarget(target)}
      teamName={team?.name ?? null}
      initialActivity={activity.map((row) => ({
        id: row.id,
        action: row.action,
        userId: row.userId,
        userName: row.user?.name ?? null,
        createdAt: row.createdAt.toISOString(),
        payload:
          row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
            ? (row.payload as Record<string, unknown>)
            : null,
      }))}
      members={members.map((m) => ({
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
      }))}
      initialTasks={tasks.map<ClientTask>((t) => ({
        id: t.id,
        targetId: t.targetId,
        workspaceId: t.workspaceId,
        title: t.title,
        notes: t.notes,
        status: t.status,
        dueDate: t.dueDate ? t.dueDate.toISOString() : null,
        dueTime: t.dueTime,
        completedAt: t.completedAt ? t.completedAt.toISOString() : null,
        assignees: t.assignees.map((a) => ({
          userId: a.userId,
          name: a.user.name,
        })),
        createdBy: t.createdBy,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      }))}
      readOnly={readOnly}
      unreadCount={unreadCount}
      currentUserId={session.userId}
      canManageAllTasks={canManageAllTasks}
    />
  );
}
