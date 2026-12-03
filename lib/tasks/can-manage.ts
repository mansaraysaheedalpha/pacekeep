import "server-only";

import { prisma } from "@/lib/db/prisma";
import { isTeamAdmin } from "@/lib/db/queries/teams";
import type { CurrentSession } from "@/lib/auth/session";

// Workspace admins, and team_admins of the target's team, may change
// the status of any task under that target.
export async function canManageAllTasksOnTarget(
  session: CurrentSession,
  teamId: string | null,
): Promise<boolean> {
  if (session.role === "admin") return true;
  if (!teamId) return false;
  return isTeamAdmin(prisma, {
    workspaceId: session.workspaceId,
    teamId,
    userId: session.userId,
  });
}
