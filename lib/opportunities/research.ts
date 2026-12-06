import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { companyFactsBlock } from "@/lib/assistant/facts";
import { runTool, TOOL_DEFS, type ToolCtx } from "@/lib/assistant/tools";
import { collectSeenUrls, crmSummary, crmSummaryText, OPP_KINDS, parseReport } from "@/lib/opportunities/logic";

// Opportunity research: "What else could we sell to this market?". Built
// like the Prospector (lib/assistant/prospector.ts): each step runs model
// calls for ~25s, saves the conversation to opportunity_research, and the
// screen calls the next step until it's done (Vercel stops at 60s).
//
// Privacy: the model only gets Company facts, service packages and CRM
// aggregates (counts by industry and lost reason). No lead names, contacts
// or notes, and no CRM tools.

const MODEL = "claude-opus-5-5";
const STEP_BUDGET_MS = 25_000;
const MAX_MESSAGES = 80;
export const KEEP_DAYS = 60;

export const querySchema = z.object({
  market: z.string().trim().min(3).max(150),
  focus: z.string().trim().max(300).optional().default(""),
});
export type ResearchQuery = z.infer<typeof querySchema>;

const SUBMIT: Anthropic.Tool = {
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

const PROMPT = `You research revenue opportunities for the company: what else it could sell to a given market.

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

const ALLOWED = new Set(["read_our_website"]);

async function finish(id: string, convo: Anthropic.MessageParam[], raw: unknown) {
  const report = parseReport(raw, collectSeenUrls(convo));
  if (report.opportunities.length === 0) {
    await prisma.opportunityResearch.update({
      where: { id },
      data: { status: "failed", error: "No opportunities with real sources were found. Try a different market or focus.", lockedUntil: null },
    });
    return;
  }
  await prisma.opportunityResearch.update({ where: { id }, data: { status: "done", results: report, lockedUntil: null } });
}

// Runs one step. Returns quickly if another step holds the lock.
export async function runStep(id: string, ctx: ToolCtx): Promise<void> {
  const now = new Date();
  const claimed = await prisma.opportunityResearch.updateMany({
    where: {
      id, workspaceId: ctx.workspaceId, userId: ctx.userId, status: "running",
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
    data: { lockedUntil: new Date(now.getTime() + 58_000) },
  });
  if (claimed.count === 0) return;

  const r = await prisma.opportunityResearch.findUniqueOrThrow({ where: { id } });
  const convo = r.messages as unknown as Anthropic.MessageParam[];
  const [facts, ws] = await Promise.all([
    companyFactsBlock(ctx.workspaceId),
    prisma.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { name: true } }),
  ]);
  const system: Anthropic.TextBlockParam[] = [
    { type: "text", text: PROMPT },
    { type: "text", text: `Company: ${ws?.name ?? ""}\n\n${facts}`, cache_control: { type: "ephemeral" } },
  ];
  const tools: Anthropic.ToolUnion[] = [
    ...TOOL_DEFS.filter((t) => ALLOWED.has(t.name)),
    SUBMIT,
    { type: "web_search_20260209", name: "web_search" },
    { type: "web_fetch_20260209", name: "web_fetch", max_content_tokens: 20000 },
  ];
  const client = new Anthropic({ maxRetries: 0, timeout: 32_000 });
  const save = (data: { status?: string; error?: string }) =>
    prisma.opportunityResearch.update({ where: { id }, data: { messages: convo as object, lockedUntil: null, ...data } });

  try {
    while (Date.now() - now.getTime() < STEP_BUDGET_MS) {
      if (convo.length > MAX_MESSAGES) {
        await save({ status: "failed", error: "The research took too many steps. Try a narrower market." });
        return;
      }
      const res = await client.messages.create({
        model: MODEL,
        max_tokens: 10000,
        output_config: { effort: "low" },
        system,
        tools,
        messages: convo,
      });
      convo.push({ role: "assistant", content: res.content });
      if (res.stop_reason === "pause_turn") continue;
      if (res.stop_reason === "refusal") {
        await save({ status: "failed", error: "The assistant couldn't run this research. Try different words." });
        return;
      }
      const submit = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === "submit_report");
      if (submit) {
        await save({});
        await finish(id, convo, submit.input);
        return;
      }
      if (res.stop_reason !== "tool_use") {
        convo.push({ role: "user", content: "Please call submit_report now with what you've found." });
        continue;
      }
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const b of res.content) {
        if (b.type !== "tool_use") continue;
        const out = ALLOWED.has(b.name)
          ? await runTool(b.name, b.input, ctx)
          : { result: { error: "Not available here." }, isError: true };
        results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(out.result), is_error: out.isError });
      }
      convo.push({ role: "user", content: results });
    }
    await save({});
  } catch (e) {
    console.error("[opportunity-research]", e);
    if (e instanceof Anthropic.APIError && (e.status === 400 || e.status === 401 || e.status === 403)) {
      await save({ status: "failed", error: "The research failed. Try again." });
    } else {
      while (convo.length && convo[convo.length - 1].role === "assistant" && convo.length > 1) {
        const last = convo[convo.length - 1];
        if (Array.isArray(last.content) && last.content.some((b) => b.type === "tool_use")) convo.pop();
        else break;
      }
      await save({});
    }
  }
}
