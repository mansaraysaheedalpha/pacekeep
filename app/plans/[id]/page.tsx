import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getPlanById, isPlanReadOnly } from "@/lib/db/queries/plans";
import {
  getTargetsForPlan,
  getWorkspaceMembers,
} from "@/lib/db/queries/targets";
import { CurrentPlanScreen } from "@/components/current-plan/current-plan-screen";
import { toClientTarget } from "@/components/current-plan/types";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const session = await getCurrentSession();
  const { id } = await params;
  const plan = await getPlanById(session.workspaceId, id);
  if (!plan) return { title: "Plan" };
  return { title: plan.name };
}

export default async function PlanDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getCurrentSession();
  const { id } = await params;

  const plan = await getPlanById(session.workspaceId, id);
  if (!plan) notFound();

  const [workspace, targets, members] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: session.workspaceId },
      select: { name: true },
    }),
    getTargetsForPlan(session.workspaceId, plan.id),
    getWorkspaceMembers(session.workspaceId),
  ]);
  if (!workspace) notFound();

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
      readOnly={isPlanReadOnly(plan)}
      headerVariant="detail"
      backHref="/plans"
    />
  );
}
