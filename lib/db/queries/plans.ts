import "server-only";

import { prisma } from "@/lib/db/prisma";
import { todayUtc } from "@/lib/date";

// All query helpers take workspaceId as a required first argument. The raw
// `prisma` import is used for cross-tenant safety filtering — every query
// includes a workspaceId equality check, mirroring scopedDb at the call site.

export async function getCurrentPlan(workspaceId: string, now: Date = new Date()) {
  const today = todayUtc(now);

  // Plan whose date window contains today.
  const active = await prisma.plan.findFirst({
    where: {
      workspaceId,
      archivedAt: null,
      startsOn: { lte: today },
      endsOn: { gte: today },
    },
    orderBy: { startsOn: "desc" },
  });
  if (active) return active;

  // No active plan today — fall back to the most recent past plan.
  const recent = await prisma.plan.findFirst({
    where: { workspaceId, archivedAt: null, endsOn: { lt: today } },
    orderBy: { endsOn: "desc" },
  });
  if (recent) return recent;

  // No past plan either — fall back to the soonest upcoming plan, if any.
  const upcoming = await prisma.plan.findFirst({
    where: { workspaceId, archivedAt: null, startsOn: { gt: today } },
    orderBy: { startsOn: "asc" },
  });
  return upcoming ?? null;
}

export type GroupedPlans = {
  current: Awaited<ReturnType<typeof getCurrentPlan>> | null;
  upcoming: Awaited<ReturnType<typeof getCurrentPlan>>[];
  past: Awaited<ReturnType<typeof getCurrentPlan>>[];
};

export async function getAllPlans(
  workspaceId: string,
  now: Date = new Date(),
): Promise<GroupedPlans> {
  const today = todayUtc(now);
  const plans = await prisma.plan.findMany({
    where: { workspaceId, archivedAt: null },
    orderBy: { startsOn: "desc" },
  });

  const current = plans.find(
    (p) =>
      p.startsOn.getTime() <= today.getTime() &&
      p.endsOn.getTime() >= today.getTime(),
  );
  const upcoming = plans.filter((p) => p.startsOn.getTime() > today.getTime());
  const past = plans.filter((p) => p.endsOn.getTime() < today.getTime());

  return { current: current ?? null, upcoming, past };
}

export async function createPlan(
  workspaceId: string,
  input: { name: string; startsOn: Date; endsOn: Date },
) {
  return prisma.plan.create({
    data: { workspaceId, ...input },
  });
}

export async function updatePlan(
  workspaceId: string,
  id: string,
  patch: { name?: string; startsOn?: Date; endsOn?: Date },
) {
  // updateMany so we can scope by workspaceId without leaking other tenants.
  const result = await prisma.plan.updateMany({
    where: { id, workspaceId },
    data: patch,
  });
  if (result.count === 0) return null;
  return prisma.plan.findFirst({ where: { id, workspaceId } });
}

export async function archivePlan(workspaceId: string, id: string) {
  const result = await prisma.plan.updateMany({
    where: { id, workspaceId, archivedAt: null },
    data: { archivedAt: new Date() },
  });
  return result.count > 0;
}
