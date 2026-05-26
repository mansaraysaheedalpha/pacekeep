import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getCurrentPlan, isPlanReadOnly } from "@/lib/db/queries/plans";
import {
  getTargetsForPlan,
  getWorkspaceMembers,
} from "@/lib/db/queries/targets";
import { getMembershipsForUser } from "@/lib/db/queries/workspaces";
import { listJoinCodes } from "@/lib/db/queries/join-codes";
import { countUnreadForUser } from "@/lib/db/queries/notifications";
import { CurrentPlanScreen } from "@/components/current-plan/current-plan-screen";
import { NoPlanHome } from "@/components/current-plan/no-plan-home";
import { NoTeamsHome } from "@/components/current-plan/no-teams-home";
import { toClientTarget } from "@/components/current-plan/types";

export const metadata: Metadata = { title: "Current Plan" };

export default async function HomePage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");

  const [workspace, plan, memberships, unreadCount, teamCount] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: session.workspaceId },
      select: { id: true, name: true },
    }),
    getCurrentPlan(session.workspaceId),
    getMembershipsForUser(session.userId),
    countUnreadForUser({
      workspaceId: session.workspaceId,
      userId: session.userId,
    }),
    // Drives the first-run team-CTA branch below. Counts only active
    // teams so a workspace whose teams are all archived still sees the
    // empty state (and re-prompts the admin to create a new one).
    prisma.team.count({
      where: { workspaceId: session.workspaceId, archivedAt: null },
    }),
  ]);

  if (!workspace) redirect("/signin");

  const workspaceMemberships = memberships.map((m) => ({
    workspaceId: m.workspaceId,
    name: m.workspace.name,
    role: m.role as "admin" | "member",
  }));

  // Admins get a copy-friendly invite code on the home screen so a fresh
  // founder doesn't have to dig through Settings on their first visit.
  // Dismissed per (device, workspace) via localStorage on the client side.
  let welcomeCode: string | null = null;
  if (session.role === "admin") {
    const { active } = await listJoinCodes(session.workspaceId);
    // listJoinCodes orders by createdAt DESC — pick the newest active code.
    welcomeCode = active[0]?.code ?? null;
  }

  // v2 first-run: zero teams → single CTA "Create your first team".
  // This deliberately takes precedence over the no-plan branch so brand-new
  // workspaces don't see a "Create your first plan" CTA that bypasses the
  // team-as-organizing-unit mental model.
  if (teamCount === 0) {
    return (
      <NoTeamsHome
        workspaceId={workspace.id}
        workspaceName={workspace.name}
        workspaceMemberships={workspaceMemberships}
        currentUserId={session.userId}
        unreadCount={unreadCount}
        welcomeCode={welcomeCode}
        isAdmin={session.role === "admin"}
      />
    );
  }

  if (!plan) {
    return (
      <NoPlanHome
        workspaceId={workspace.id}
        workspaceName={workspace.name}
        workspaceMemberships={workspaceMemberships}
        currentUserId={session.userId}
        unreadCount={unreadCount}
        welcomeCode={welcomeCode}
      />
    );
  }

  const [targets, members] = await Promise.all([
    getTargetsForPlan(session.workspaceId, plan.id),
    getWorkspaceMembers(session.workspaceId),
  ]);

  return (
    <CurrentPlanScreen
      workspaceName={workspace.name}
      workspaceMemberships={workspaceMemberships}
      plan={{
        id: plan.id,
        workspaceId: plan.workspaceId,
        name: plan.name,
        startsOn: plan.startsOn.toISOString(),
        endsOn: plan.endsOn.toISOString(),
      }}
      initialTargets={targets.map(toClientTarget)}
      members={members.map((m) => ({
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
      }))}
      currentUserId={session.userId}
      readOnly={isPlanReadOnly(plan)}
      headerVariant="home"
      unreadCount={unreadCount}
      welcomeCode={welcomeCode}
    />
  );
}
