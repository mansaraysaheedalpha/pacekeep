import type { Metadata } from "next";
import { CompanyFactsScreen } from "@/components/settings/company-facts-screen";
import { getCurrentSession } from "@/lib/auth/session";
import { STRATEGY_CATEGORIES } from "@/lib/company-facts";
import { listKnowledgeEntries } from "@/lib/company-knowledge/service";

export const metadata: Metadata = { title: "Marketing strategy" };

export default async function MarketingStrategyPage() {
  const session = await getCurrentSession();
  const facts = await listKnowledgeEntries(session.workspaceId, STRATEGY_CATEGORIES);
  return <CompanyFactsScreen strategy facts={facts} canEdit={session.role === "admin"} />;
}
