import "server-only";

import { formatCompanyKnowledge } from "@/lib/company-knowledge/logic";
import { companyKnowledgeSources, listKnowledgeEntries } from "@/lib/company-knowledge/service";

// Company facts formatted for the assistant's system prompt.
export async function companyFactsBlock(workspaceId: string): Promise<string> {
  const [facts, sources] = await Promise.all([listKnowledgeEntries(workspaceId), companyKnowledgeSources(workspaceId)]);
  return formatCompanyKnowledge(facts, sources);
}
