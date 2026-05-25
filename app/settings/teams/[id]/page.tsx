import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import {
  getTargetsForTeam,
  getTeamById,
  getTeamMembers,
  isTeamAdmin,
} from "@/lib/db/queries/teams";
import { listMembers } from "@/lib/db/queries/members";
import { TeamDetailScreen } from "@/components/settings/team-detail-screen";
import type { LocalTarget } from "@/lib/local/types";

export const metadata: Metadata = { title: "Team" };

export default async function TeamDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getCurrentSession();

  const team = await getTeamById(session.workspaceId, id);
  if (!team) notFound();

  const [
    workspace,
    members,
    allWorkspaceMembers,
    targetCount,
    recentTargets,
    viewerIsTeamAdmin,
  ] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: session.workspaceId },
      select: { name: true },
    }),
    getTeamMembers(session.workspaceId, team.id),
    // For the "Add member" picker — everyone in the workspace.
    listMembers(session.workspaceId),
    prisma.target.count({
      where: { workspaceId: session.workspaceId, teamId: team.id },
    }),
    getTargetsForTeam(session.workspaceId, team.id, 5),
    // Only the viewer's team_admin status matters for capability
    // gating; workspace admins bypass this check entirely.
    session.role === "admin"
      ? Promise.resolve(true)
      : prisma.$transaction((tx) =>
          isTeamAdmin(tx, {
            workspaceId: session.workspaceId,
            teamId: team.id,
            userId: session.userId,
          }),
        ),
  ]);
  if (!workspace) redirect("/signin");

  const memberIdSet = new Set(members.map((m) => m.userId));
  const candidates = allWorkspaceMembers
    .filter((m) => !memberIdSet.has(m.userId))
    .map((m) => ({ userId: m.userId, name: m.name, email: m.email }));

  return (
    <TeamDetailScreen
      workspaceName={workspace.name}
      team={{
        id: team.id,
        name: team.name,
        archivedAt: team.archivedAt ? team.archivedAt.toISOString() : null,
        targetCount,
      }}
      members={members.map((m) => ({
        userId: m.userId,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        joinedAt: m.joinedAt.toISOString(),
      }))}
      candidates={candidates}
      recentTargets={recentTargets.map<LocalTarget>((t) => ({
        id: t.id,
        planId: t.planId,
        workspaceId: t.workspaceId,
        teamId: t.teamId,
        cadence: t.cadence,
        startsOn: t.startsOn ? t.startsOn.toISOString() : null,
        endsOn: t.endsOn ? t.endsOn.toISOString() : null,
        title: t.title,
        notes: t.notes,
        status: t.status,
        dueDate: t.dueDate ? t.dueDate.toISOString() : null,
        completedAt: t.completedAt ? t.completedAt.toISOString() : null,
        ownerUserId: t.ownerUserId,
        ownerName: t.owner?.name ?? null,
        createdBy: t.createdBy,
        carriedOverFrom: t.carriedOverFrom,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      }))}
      myCapabilities={{
        canManage: session.role === "admin" || viewerIsTeamAdmin,
        canArchive: session.role === "admin",
      }}
      workspaceId={session.workspaceId}
      currentUserId={session.userId}
    />
  );
}
