import "server-only";

import { prisma } from "@/lib/db/prisma";
import { categoryInfo, FACT_CATEGORIES, isFactStale } from "@/lib/company-facts";

// Company facts formatted for the assistant's system prompt.
export async function companyFactsBlock(workspaceId: string): Promise<string> {
  const facts = await prisma.companyFact.findMany({
    where: { workspaceId },
    select: { category: true, title: true, body: true, reviewBy: true },
    orderBy: { createdAt: "asc" },
  });
  const now = new Date();
  const parts: string[] = [];
  for (const c of FACT_CATEGORIES) {
    const items = facts.filter((f) => categoryInfo(f.category).key === c.key);
    parts.push(`## ${c.label}`);
    if (items.length === 0) parts.push("(empty)");
    for (const f of items) {
      parts.push(`### ${f.title}${isFactStale(f.reviewBy, now) ? " [NEEDS REVIEW]" : ""}\n${f.body}`);
    }
  }
  return `<company_facts>\n${parts.join("\n\n")}\n</company_facts>`;
}
