import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { KEEP_DAYS } from "@/lib/assistant/prospector";
import { ProspectorScreen, type SearchRow } from "@/components/crm/prospector-screen";

export const metadata: Metadata = { title: "Find prospects" };

export default async function ProspectorPage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const where = { workspaceId: session.workspaceId, userId: session.userId };
  await prisma.prospectSearch.deleteMany({ where: { ...where, createdAt: { lt: new Date(Date.now() - KEEP_DAYS * 86_400_000) } } });
  const [searches, offers] = await Promise.all([
    prisma.prospectSearch.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, status: true, query: true, results: true, error: true, createdAt: true },
    }),
    prisma.companyFact.findMany({ where: { workspaceId: session.workspaceId, category: "offers" }, select: { title: true }, orderBy: { createdAt: "asc" } }),
  ]);
  return (
    <ProspectorScreen
      services={offers.map((o) => o.title)}
      initial={searches.map((s) => ({ ...s, createdAt: s.createdAt.toISOString() }) as SearchRow)}
      enabled={Boolean(process.env.ANTHROPIC_API_KEY)}
    />
  );
}
