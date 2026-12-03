import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getMembershipsForUser } from "@/lib/db/queries/workspaces";
import { listJoinCodes } from "@/lib/db/queries/join-codes";
import { countUnreadForUser } from "@/lib/db/queries/notifications";
import { getTeamsForWorkspace } from "@/lib/db/queries/teams";
import { NoTeamsHome } from "@/components/current-plan/no-teams-home";
import { TeamsHome } from "@/components/home/teams-home";

export const metadata: Metadata = { title: "Home" };

// v2 home. Two states:
//
//   teamCount === 0  → NoTeamsHome with single CTA "Create your first team"
//   teamCount  >= 1  → TeamsHome with a tap-through list of teams
//
// Plans no longer drive the home screen — the v1 "Create your first plan"
// path was retired here because teams now own the work-tracking surface.
// /plans routes are gone; the only place to drill into a team and its
// targets is via this list.
export default async function HomePage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");

  const [workspace, user, memberships, unreadCount, teams] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: session.workspaceId },
      select: { id: true, name: true },
    }),
    // Just the name — the header avatar uses the initial for the
    // fallback and links to /profile for full account ops.
    prisma.user.findUnique({
      where: { id: session.userId },
      select: { name: true },
    }),
    getMembershipsForUser(session.userId),
    countUnreadForUser({
      workspaceId: session.workspaceId,
      userId: session.userId,
    }),
    // Active teams only — archived ones live behind the collapse on
    // /settings. Counts come bundled via the same query so we don't
    // need a second round-trip for the list rendering below.
    getTeamsForWorkspace(session.workspaceId, { includeArchived: false }),
  ]);

  if (!workspace) redirect("/signin");
  if (!user) redirect("/signin");

  const workspaceMemberships = memberships.map((m) => ({
    workspaceId: m.workspaceId,
    name: m.workspace.name,
    role: m.role as "admin" | "member",
  }));

  // Admins see a copy-friendly invite code on the home screen so a fresh
  // founder doesn't have to dig through Settings on their first visit.
  // Dismissed per (device, workspace) via localStorage in the banner.
  let welcomeCode: string | null = null;
  if (session.role === "admin") {
    const { active } = await listJoinCodes(session.workspaceId);
    // listJoinCodes orders by createdAt DESC — newest active code wins.
    welcomeCode = active[0]?.code ?? null;
  }

  if (teams.length === 0) {
    return (
      <NoTeamsHome
        workspaceId={workspace.id}
        workspaceName={workspace.name}
        workspaceMemberships={workspaceMemberships}
        currentUserId={session.userId}
        currentUserName={user.name}
        unreadCount={unreadCount}
        welcomeCode={welcomeCode}
        isAdmin={session.role === "admin"}
      />
    );
  }

  return (
    <TeamsHome
      workspaceId={workspace.id}
      workspaceName={workspace.name}
      workspaceMemberships={workspaceMemberships}
      currentUserId={session.userId}
      currentUserName={user.name}
      unreadCount={unreadCount}
      welcomeCode={welcomeCode}
      isAdmin={session.role === "admin"}
      teams={teams.map((t) => ({
        id: t.id,
        name: t.name,
        memberCount: t.memberCount,
        targetCount: t.targetCount,
      }))}
    />
  );
}
