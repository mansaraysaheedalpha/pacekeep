import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getOpportunity } from "@/lib/opportunities/service";
import { cleanAnswers } from "@/lib/opportunities/logic";
import { OpportunityEditor } from "@/components/crm/opportunity-editor";

export const metadata: Metadata = { title: "Opportunity" };

export default async function OpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const { id } = await params;
  const [opp, members, packages] = await Promise.all([
    id === "new" ? null : getOpportunity(session.workspaceId, id),
    prisma.workspaceMember.findMany({ where: { workspaceId: session.workspaceId }, select: { userId: true, user: { select: { name: true } } } }),
    prisma.servicePackage.findMany({ where: { workspaceId: session.workspaceId, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  if (id !== "new" && !opp) notFound();
  return (
    <OpportunityEditor
      id={opp?.id ?? null}
      initial={{
        title: opp?.title ?? "",
        kind: opp?.kind ?? "new_product",
        status: opp?.status ?? "idea",
        ownerId: opp?.ownerId ?? session.userId,
        market: opp?.market ?? "",
        problem: opp?.problem ?? "",
        whoHasIt: opp?.whoHasIt ?? "",
        howToServe: opp?.howToServe ?? "",
        pricingModel: opp?.pricingModel ?? "",
        evidence: Array.isArray(opp?.evidence) ? (opp.evidence as string[]) : [],
        answers: cleanAnswers(opp?.answers),
        packageId: opp?.packageId ?? null,
      }}
      members={members.map((m) => ({ id: m.userId, name: m.user.name }))}
      packages={packages}
      isAdmin={session.role === "admin"}
    />
  );
}
