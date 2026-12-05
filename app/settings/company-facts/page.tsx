import type { Metadata } from "next";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { CompanyFactsScreen } from "@/components/settings/company-facts-screen";

export const metadata: Metadata = { title: "Company facts" };

export default async function CompanyFactsPage() {
  const session = await getCurrentSession();
  const facts = await prisma.companyFact.findMany({
    where: { workspaceId: session.workspaceId },
    select: { id: true, category: true, title: true, body: true, reviewBy: true, updatedAt: true, updatedBy: { select: { name: true } } },
    orderBy: [{ createdAt: "asc" }],
  });
  return (
    <CompanyFactsScreen
      canEdit={session.role === "admin"}
      facts={facts.map((f) => ({
        id: f.id,
        category: f.category,
        title: f.title,
        body: f.body,
        reviewBy: f.reviewBy ? f.reviewBy.toISOString() : null,
        updatedAt: f.updatedAt.toISOString(),
        updatedByName: f.updatedBy?.name ?? null,
      }))}
    />
  );
}
