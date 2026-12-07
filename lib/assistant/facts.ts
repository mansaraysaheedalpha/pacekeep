import "server-only";

import { formatCompanyKnowledge } from "@/lib/company-knowledge/logic";
import { companyKnowledgeSources, listKnowledgeEntries } from "@/lib/company-knowledge/service";
import { strategyRecords } from "@/lib/marketing/strategy-service";

// Company facts formatted for the assistant's system prompt.
export async function companyFactsBlock(workspaceId: string): Promise<string> {
  const [facts, sources, [plans, audiences]] = await Promise.all([
    listKnowledgeEntries(workspaceId), companyKnowledgeSources(workspaceId), strategyRecords(workspaceId, true),
  ]);
  return formatCompanyKnowledge(facts, { ...sources, plans, audiences });
}
