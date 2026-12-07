import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { FactCategory } from "@/lib/company-facts";

export async function listKnowledgeEntries(workspaceId: string, categories?: readonly FactCategory[]) {
  const facts = await prisma.companyFact.findMany({
    where: { workspaceId, ...(categories ? { category: { in: [...categories] } } : {}) },
    select: { id: true, category: true, title: true, body: true, reviewBy: true, updatedAt: true, updatedBy: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  });
  return facts.map(({ updatedBy, reviewBy, updatedAt, ...entry }) => ({
    ...entry, reviewBy: reviewBy?.toISOString() ?? null, updatedAt: updatedAt.toISOString(),
    updatedByName: updatedBy?.name ?? null,
  }));
}

export async function companyKnowledgeSources(workspaceId: string) {
  const [brand, packages] = await Promise.all([
    prisma.workspaceBranding.findUnique({
      where: { workspaceId }, select: { legalName: true, tagline: true, website: true },
    }),
    prisma.servicePackage.findMany({
      where: { workspaceId, archivedAt: null },
      select: { id: true, name: true, description: true, price: true, currency: true, billing: true, unit: true, priceIsFrom: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return { brand, packages };
}
