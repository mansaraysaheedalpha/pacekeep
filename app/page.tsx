import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getCurrentPlan } from "@/lib/db/queries/plans";
import {
  getTargetsForPlan,
  getWorkspaceMembers,
} from "@/lib/db/queries/targets";
import { CurrentPlanScreen } from "@/components/current-plan/current-plan-screen";
import { NoCurrentPlanState } from "@/components/current-plan/plan-empty-state";
import { toClientTarget } from "@/components/current-plan/types";

export default async function HomePage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");

  const [workspace, plan] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: session.workspaceId },
      select: { id: true, name: true },
    }),
    getCurrentPlan(session.workspaceId),
  ]);

  if (!workspace) redirect("/signin");

  if (!plan) {
    return (
      <main className="flex min-h-screen flex-col bg-gray-50">
        <NoCurrentPlanState />
      </main>
    );
  }

  const [targets, members] = await Promise.all([
    getTargetsForPlan(session.workspaceId, plan.id),
    getWorkspaceMembers(session.workspaceId),
  ]);

  return (
    <CurrentPlanScreen
      workspaceName={workspace.name}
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
    />
  );
}
