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
import { countUnreadForUser } from "@/lib/db/queries/notifications";
import { TargetDetailScreen } from "@/components/target-detail/target-detail-screen";
import { toClientTarget } from "@/components/current-plan/types";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const session = await getOptionalSession();
  if (!session) return { title: "Target" };
  const { id } = await params;
  const target = await getTargetById(session.workspaceId, id);
  if (!target) return { title: "Target" };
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

  const [workspace, activity, members, plan, unreadCount] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: session.workspaceId },
      select: { name: true },
    }),
    getTargetActivity(session.workspaceId, target.id),
    getWorkspaceMembers(session.workspaceId),
    getPlanById(session.workspaceId, target.planId),
    countUnreadForUser({
      workspaceId: session.workspaceId,
      userId: session.userId,
    }),
  ]);

  if (!workspace) redirect("/signin");
  const readOnly = plan ? isPlanReadOnly(plan) : false;

  return (
    <TargetDetailScreen
      workspaceName={workspace.name}
      initialTarget={toClientTarget(target)}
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
      readOnly={readOnly}
      unreadCount={unreadCount}
      currentUserId={session.userId}
    />
  );
}
