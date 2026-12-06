import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { workspaceCurrency } from "@/lib/workspace-currency-service";
import { QuoteBuilder } from "@/components/crm/quote-builder";

export const metadata: Metadata = { title: "New quote" };

export default async function NewQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const { id } = await params;
  const [lead, packages, currency] = await Promise.all([
    prisma.lead.findFirst({ where: { id, workspaceId: session.workspaceId }, select: { id: true, company: true } }),
    prisma.servicePackage.findMany({
      where: { workspaceId: session.workspaceId, archivedAt: null },
      orderBy: { name: "asc" },
    }),
    workspaceCurrency(session.workspaceId),
  ]);
  if (!lead) notFound();
  return (
    <QuoteBuilder
      leadId={lead.id}
      company={lead.company}
      defaultCurrency={currency}
      packages={packages.map((p) => ({ ...p, archived: false }))}
    />
  );
}
