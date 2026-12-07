import "server-only";

import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { campaignReport } from "./service";
import { strategyCommandSchema } from "./strategy-schemas";

const fail = (error: string) => ({ ok: false as const, error });
const success = { ok: true as const, data: null };

export async function runStrategyCommand(ctx: CurrentSession, raw: unknown) {
  if (ctx.role !== "admin") return fail("Only workspace admins can edit plans and audiences.");
  const parsed = strategyCommandSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const data = parsed.data;
  const { workspaceId } = ctx;
  const where = { workspaceId, id: data.id ?? undefined };
  switch (data.kind) {
    case "archivePlan": {
      const result = await prisma.marketingPlan.updateMany({ where, data: { status: "archived" } });
      return result.count ? success : fail("Plan not found.");
    }
    case "archiveAudience": {
      const result = await prisma.audience.updateMany({ where, data: { archivedAt: new Date() } });
      return result.count ? success : fail("Audience not found.");
    }
    case "deletePlan": {
      const result = await prisma.marketingPlan.deleteMany({ where });
      return result.count ? success : fail("Plan not found.");
    }
    case "deleteAudience": {
      const result = await prisma.audience.deleteMany({ where });
      return result.count ? success : fail("Audience not found.");
    }
    case "saveAudience": {
      const { kind: _kind, id, ...fields } = data;
      if (id) {
        const result = await prisma.audience.updateMany({ where, data: fields });
        return result.count ? success : fail("Audience not found.");
      }
      await prisma.audience.create({ data: { ...fields, workspaceId } });
      return success;
    }
    case "savePlan": {
      const { kind: _kind, id, projectIds, budgetCurrency, ...fields } = data;
      return prisma.$transaction(async (tx) => {
        const owner = await tx.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId, userId: fields.ownerId } }, select: { userId: true },
        });
        if (!owner) return fail("Choose an owner in this workspace.");
        if (projectIds.length) {
          const projects = await tx.target.count({ where: { workspaceId, id: { in: projectIds } } });
          if (projects !== projectIds.length) return fail("Choose projects in this workspace.");
        }
        const currency = fields.budgetAmount === null ? null : budgetCurrency ||
          (await tx.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { defaultCurrency: true } })).defaultCurrency;
        const projects = projectIds.map((targetId) => ({ targetId }));
        if (id) {
          const plan = await tx.marketingPlan.updateMany({ where: { workspaceId, id }, data: { ...fields, budgetCurrency: currency } });
          if (!plan.count) return fail("Plan not found.");
          await tx.marketingPlanProject.deleteMany({ where: { planId: id, plan: { workspaceId } } });
          if (projects.length) await tx.marketingPlanProject.createMany({ data: projects.map((project) => ({ ...project, planId: id })) });
        } else {
          await tx.marketingPlan.create({
            data: { ...fields, budgetCurrency: currency, workspaceId, createdBy: ctx.userId, projects: { create: projects } },
          });
        }
        return success;
      });
    }
  }
}

export function strategyRecords(workspaceId: string, activeOnly = false) {
  return Promise.all([
    prisma.marketingPlan.findMany({
      where: { workspaceId, ...(activeOnly ? { status: "active" } : {}) }, orderBy: { name: "asc" },
      include: { projects: { where: { target: { workspaceId } }, select: { target: { select: { title: true } } } } },
    }),
    prisma.audience.findMany({
      where: { workspaceId, ...(activeOnly ? { archivedAt: null } : {}) }, orderBy: { name: "asc" },
    }),
  ]);
}

export async function marketingPlanView(workspaceId: string, id: string) {
  const plan = await prisma.marketingPlan.findFirst({
    where: { workspaceId, id },
    include: {
      projects: {
        where: { target: { workspaceId } },
        select: { target: { select: { id: true, title: true } } },
      },
      campaigns: { where: { workspaceId }, select: { id: true, name: true, status: true }, orderBy: { name: "asc" } },
    },
  });
  if (!plan) return null;
  const [results, membership] = await Promise.all([
    campaignReport(workspaceId, null, plan.campaigns.map((campaign) => campaign.id)),
    prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: plan.ownerId } },
      select: { user: { select: { name: true } } },
    }),
  ]);
  return { plan, results, ownerName: membership?.user.name ?? null };
}
