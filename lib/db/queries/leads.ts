import "server-only";

import type { LeadStage, Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { todayUtc } from "@/lib/date";

// Tenant-scoped CRM reads. Every query filters on workspaceId.

export const leadListSelect = {
  id: true,
  company: true,
  contactName: true,
  phone: true,
  industry: true,
  stage: true,
  value: true,
  nextFollowUpOn: true,
  nextAction: true,
  updatedAt: true,
  owner: { select: { id: true, name: true } },
  qualification: { select: { score: true, recommendation: true } },
} satisfies Prisma.LeadSelect;

export type LeadListRow = Prisma.LeadGetPayload<{ select: typeof leadListSelect }>;

export type LeadFilter = {
  stage?: LeadStage | "open" | "all";
  ownerId?: string;
  followUpDue?: boolean;
  q?: string;
};

export async function getLeads(
  workspaceId: string,
  filter: LeadFilter,
  now: Date = new Date(),
): Promise<LeadListRow[]> {
  const where: Prisma.LeadWhereInput = { workspaceId };
  const stage = filter.stage ?? "open";
  if (stage === "open") where.stage = { notIn: ["won", "lost"] };
  else if (stage !== "all") where.stage = stage;
  if (filter.ownerId) where.ownerId = filter.ownerId;
  if (filter.followUpDue) {
    where.nextFollowUpOn = { lte: todayUtc(now) };
    where.stage = { notIn: ["won", "lost"] };
  }
  if (filter.q) {
    where.OR = [
      { company: { contains: filter.q, mode: "insensitive" } },
      { contactName: { contains: filter.q, mode: "insensitive" } },
    ];
  }
  return prisma.lead.findMany({
    where,
    orderBy: [
      { nextFollowUpOn: { sort: "asc", nulls: "last" } },
      { updatedAt: "desc" },
    ],
    select: leadListSelect,
    take: 500,
  });
}

export type PipelineSummary = {
  byStage: Record<LeadStage, { count: number; value: number }>;
  followUpsDue: number;
};

export async function getPipelineSummary(
  workspaceId: string,
  now: Date = new Date(),
): Promise<PipelineSummary> {
  const [groups, followUpsDue] = await Promise.all([
    prisma.lead.groupBy({
      by: ["stage"],
      where: { workspaceId },
      _count: { _all: true },
      _sum: { value: true },
    }),
    prisma.lead.count({
      where: {
        workspaceId,
        stage: { notIn: ["won", "lost"] },
        nextFollowUpOn: { lte: todayUtc(now) },
      },
    }),
  ]);
  const byStage = {
    prospect: { count: 0, value: 0 },
    contacted: { count: 0, value: 0 },
    meeting: { count: 0, value: 0 },
    proposal: { count: 0, value: 0 },
    negotiation: { count: 0, value: 0 },
    won: { count: 0, value: 0 },
    lost: { count: 0, value: 0 },
  } satisfies PipelineSummary["byStage"];
  for (const g of groups) {
    byStage[g.stage] = { count: g._count._all, value: g._sum.value ?? 0 };
  }
  return { byStage, followUpsDue };
}

export async function getLeadById(workspaceId: string, id: string) {
  return prisma.lead.findFirst({
    where: { id, workspaceId },
    include: {
      owner: { select: { id: true, name: true } },
      creator: { select: { id: true, name: true } },
      activity: {
        orderBy: { createdAt: "desc" },
        take: 200,
        include: { user: { select: { name: true } } },
      },
    },
  });
}
