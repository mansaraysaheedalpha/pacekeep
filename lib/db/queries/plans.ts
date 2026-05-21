import "server-only";

import { Prisma, TargetStatus } from "@prisma/client";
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

// Workspace-scoped plan fetch by id. Returns null if the plan belongs to
// another workspace — same isolation pattern as getTargetById.
export async function getPlanById(workspaceId: string, id: string) {
  return prisma.plan.findFirst({
    where: { id, workspaceId },
  });
}

// "Is this plan past or archived?" — the source of truth for read-only mode.
export function isPlanReadOnly(
  plan: { endsOn: Date; archivedAt: Date | null },
  now: Date = new Date(),
): boolean {
  if (plan.archivedAt) return true;
  return plan.endsOn.getTime() < todayUtc(now).getTime();
}

export type PlanWithCounts = {
  id: string;
  workspaceId: string;
  name: string;
  startsOn: Date;
  endsOn: Date;
  archivedAt: Date | null;
  totalTargets: number;
  doneTargets: number;
};

async function decorateCounts(
  plans: { id: string; workspaceId: string; name: string; startsOn: Date; endsOn: Date; archivedAt: Date | null }[],
): Promise<PlanWithCounts[]> {
  if (plans.length === 0) return [];
  const ids = plans.map((p) => p.id);
  const grouped = await prisma.target.groupBy({
    by: ["planId", "status"],
    where: { planId: { in: ids } },
    _count: { _all: true },
  });
  const counts = new Map<string, { total: number; done: number }>();
  for (const g of grouped) {
    const c = counts.get(g.planId) ?? { total: 0, done: 0 };
    c.total += g._count._all;
    if (g.status === TargetStatus.done) c.done += g._count._all;
    counts.set(g.planId, c);
  }
  return plans.map((p) => ({
    ...p,
    totalTargets: counts.get(p.id)?.total ?? 0,
    doneTargets: counts.get(p.id)?.done ?? 0,
  }));
}

export async function getAllPlansWithCounts(
  workspaceId: string,
  now: Date = new Date(),
): Promise<{ current: PlanWithCounts | null; upcoming: PlanWithCounts[]; past: PlanWithCounts[] }> {
  const today = todayUtc(now);
  const plans = await prisma.plan.findMany({
    where: { workspaceId },
    orderBy: [{ archivedAt: "asc" }, { startsOn: "desc" }],
  });
  const decorated = await decorateCounts(
    plans.map((p) => ({
      id: p.id,
      workspaceId: p.workspaceId,
      name: p.name,
      startsOn: p.startsOn,
      endsOn: p.endsOn,
      archivedAt: p.archivedAt,
    })),
  );

  const current =
    decorated.find(
      (p) =>
        !p.archivedAt &&
        p.startsOn.getTime() <= today.getTime() &&
        p.endsOn.getTime() >= today.getTime(),
    ) ?? null;
  const upcoming = decorated.filter(
    (p) => !p.archivedAt && p.startsOn.getTime() > today.getTime(),
  );
  const past = decorated.filter(
    (p) =>
      (!!p.archivedAt && p.id !== current?.id) ||
      (!p.archivedAt && p.endsOn.getTime() < today.getTime()),
  );
  return { current, upcoming, past };
}

// Count unfinished targets in a source plan — used by the new-plan sheet to
// decide whether to show the "Carry over" checkbox.
export async function countUnfinishedTargets(
  workspaceId: string,
  planId: string,
): Promise<number> {
  return prisma.target.count({
    where: {
      workspaceId,
      planId,
      status: { not: TargetStatus.done },
    },
  });
}

// Atomic plan creation with optional carry-over. Returns the new plan id.
export async function createPlanWithCarryOver(params: {
  workspaceId: string;
  userId: string;
  name: string;
  startsOn: Date;
  endsOn: Date;
  carryOverFromPlanId?: string;
}): Promise<{ id: string; name: string; carriedOverCount: number }> {
  const { workspaceId, userId, name, startsOn, endsOn, carryOverFromPlanId } = params;

  return prisma.$transaction(async (tx) => {
    const plan = await tx.plan.create({
      data: { workspaceId, name, startsOn, endsOn },
    });

    let carriedOverCount = 0;
    if (carryOverFromPlanId) {
      const source = await tx.plan.findFirst({
        where: { id: carryOverFromPlanId, workspaceId },
        select: { id: true, name: true },
      });
      if (source) {
        const unfinished = await tx.target.findMany({
          where: {
            workspaceId,
            planId: source.id,
            status: { not: TargetStatus.done },
          },
        });

        for (const t of unfinished) {
          const created = await tx.target.create({
            data: {
              workspaceId,
              planId: plan.id,
              title: t.title,
              notes: t.notes,
              ownerUserId: t.ownerUserId,
              dueDate: t.dueDate,
              status: TargetStatus.todo,
              carriedOverFrom: t.id,
              createdBy: userId,
            },
          });

          // Source target: record that it was carried forward.
          await tx.targetActivity.create({
            data: {
              workspaceId,
              targetId: t.id,
              userId,
              action: "updated",
              payload: {
                carriedOverTo: { planId: plan.id, targetId: created.id },
              } as Prisma.InputJsonValue,
            },
          });

          // New target: record creation.
          await tx.targetActivity.create({
            data: {
              workspaceId,
              targetId: created.id,
              userId,
              action: "created",
              payload: {
                carriedOverFrom: { planId: source.id, targetId: t.id },
                title: t.title,
              } as Prisma.InputJsonValue,
            },
          });

          carriedOverCount += 1;
        }
      }
    }

    return { id: plan.id, name: plan.name, carriedOverCount };
  });
}
