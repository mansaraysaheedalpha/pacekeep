import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { collectSeenUrls, crmSummary, crmSummaryText, OPP_KINDS, parseReport } from "@/lib/opportunities/logic";

// Opportunity research: "What else could we sell to this market?". Built
// like the Prospector: it runs as a background AI job (lib/ai/jobs, kind
// "opportunity_research") on the DEEP tier, with no time limit, and the
// result is saved to opportunity_research.
//
// Privacy: the model only gets Company facts, service packages and CRM
// aggregates (counts by industry and lost reason). No lead names, contacts
// or notes, and no CRM tools.

export const KEEP_DAYS = 60;

export const querySchema = z.object({
  market: z.string().trim().min(3).max(150),
  focus: z.string().trim().max(300).optional().default(""),
});
export type ResearchQuery = z.infer<typeof querySchema>;

export const SUBMIT: Anthropic.Tool = {
  name: "submit_report",
  description: "Submit the final opportunity report. Call exactly once, when you're done. This ends the research.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      opportunities: {
        type: "array",
        description: "3 to 6 opportunities.",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            title: { type: "string", description: "Short name, e.g. 'Booking site + WhatsApp for guesthouses'." },
            kind: {
              type: "string",
              enum: [...OPP_KINDS],
              description: "existing_service = we already sell it; existing_capability = we can do it but don't package it; new_product = a new product hypothesis; recurring = recurring revenue.",
            },
            problem: { type: "string", description: "The problem you observed, in plain words." },
            evidence: { type: "array", items: { type: "string" }, description: "Source URLs you actually opened or got from search results. Never invent or guess URLs." },
            who_has_it: { type: "string", description: "Which businesses have this problem. No numbers unless a source gives them." },
            how_to_serve: { type: "string", description: "How we could serve it, tied to Company facts and packages." },
            pricing_model: { type: "string", description: "A possible pricing model (e.g. setup + monthly). Only use prices from our packages or Company facts; otherwise describe the model without numbers." },
          },
          required: ["title", "kind", "problem", "evidence", "who_has_it", "how_to_serve", "pricing_model"],
        },
      },
      note: { type: ["string", "null"], description: "Optional short note, e.g. limits of the evidence." },
    },
    required: ["opportunities", "note"],
  },
};

export const PROMPT = `You research revenue opportunities for the company: what else it could sell to a given market.

How to work:
- Use web search and read pages (news, directories, business sites, social pages, reviews, government or industry reports) to find real problems businesses in the market have. Search efficiently. If you call web_search from code it returns a JSON string: always "import json" and json.loads(...) it.
- Use read_our_website if you need to check what we offer.
- Compare what you find with Company facts, our service packages and the CRM summary (what we win, why we lose).
- Every opportunity is a hypothesis to investigate, not confirmed demand. Say so in plain words; don't overclaim.
- Evidence: only URLs you actually got from search results or opened. Never invent sources, numbers, prices or market sizes. If a source doesn't give a number, don't give one. An opportunity with no evidence will be dropped.
- Prices: only from our packages or Company facts. Otherwise describe the pricing model without numbers.
- Mix types where the evidence supports it: existing service, existing capability, new product hypothesis, recurring revenue.
- When you have 3 to 6 good opportunities (fewer if that's all the evidence supports), call submit_report once. Don't write a long reply.`;

export async function initialMessages(workspaceId: string, q: ResearchQuery): Promise<Anthropic.MessageParam[]> {
  const [packages, leads] = await Promise.all([
    prisma.servicePackage.findMany({
      where: { workspaceId, archivedAt: null },
      select: { name: true, description: true, price: true, currency: true, unit: true, billing: true, priceIsFrom: true },
      orderBy: { name: "asc" },
      take: 60,
    }),
    prisma.lead.findMany({ where: { workspaceId }, select: { stage: true, industry: true, lostReason: true }, take: 20000 }),
  ]);
  const pk = packages.length
    ? packages
        .map((p) => `- ${p.name}: ${p.priceIsFrom ? "from " : ""}${p.currency} ${p.price}${p.unit ? ` ${p.unit}` : ""}${p.billing === "monthly" ? " / month" : ""}${p.description ? ` — ${p.description.slice(0, 200)}` : ""}`)
        .join("\n")
    : "(none set up)";
  const text = [
    `Market: ${q.market}`,
    q.focus ? `Focus: ${q.focus}` : null,
    "",
    "Our service packages:",
    pk,
    "",
    "CRM summary (aggregates only):",
    crmSummaryText(crmSummary(leads)),
    "",
    "Find 3 to 6 revenue opportunities in this market and submit the report.",
  ]
    .filter((x) => x !== null)
    .join("\n");
  return [{ role: "user", content: text }];
}

export const ALLOWED = new Set(["read_our_website"]);

export async function finish(id: string, convo: Anthropic.MessageParam[], raw: unknown): Promise<string | null> {
  const report = parseReport(raw, collectSeenUrls(convo));
  if (report.opportunities.length === 0) {
    await prisma.opportunityResearch.update({
      where: { id },
      data: { status: "failed", error: "No opportunities with real sources were found. Try a different market or focus.", lockedUntil: null },
    });
    return "No opportunities with real sources were found.";
  }
  await prisma.opportunityResearch.update({ where: { id }, data: { status: "done", results: report, lockedUntil: null } });
  return null;
}
