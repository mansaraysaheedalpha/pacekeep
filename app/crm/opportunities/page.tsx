import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { KEEP_DAYS } from "@/lib/opportunities/research";
import { listOpportunities } from "@/lib/opportunities/service";
import { OpportunitiesScreen, type ResearchRow } from "@/components/crm/opportunities-screen";

export const metadata: Metadata = { title: "Opportunities" };

export default async function OpportunitiesPage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const where = { workspaceId: session.workspaceId, userId: session.userId };
  await prisma.opportunityResearch.deleteMany({ where: { ...where, createdAt: { lt: new Date(Date.now() - KEEP_DAYS * 86_400_000) } } });
  const [runs, opps] = await Promise.all([
    prisma.opportunityResearch.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, status: true, query: true, results: true, error: true, createdAt: true },
    }),
    listOpportunities(session.workspaceId),
  ]);
  return (
    <OpportunitiesScreen
      initial={runs.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }) as ResearchRow)}
      saved={opps.map((o) => ({ id: o.id, title: o.title, kind: o.kind, status: o.status, owner: o.owner?.name ?? null, market: o.market }))}
      enabled={Boolean(process.env.ANTHROPIC_API_KEY)}
    />
  );
}
