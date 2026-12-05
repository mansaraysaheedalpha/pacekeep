import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { companyFactsBlock } from "@/lib/assistant/facts";
import { runTool, TOOL_DEFS, type ToolCtx } from "@/lib/assistant/tools";

// The Prospector: finds businesses matching a brief and returns them as a
// structured list. Vercel stops a request after 60s, so a search runs in
// steps: each step does model calls for ~25s, saves the conversation to
// prospect_searches, and the screen calls the next step until it's done.

const MODEL = "claude-opus-5-5";
const STEP_BUDGET_MS = 25_000;
const MAX_MESSAGES = 80;
export const MAX_COUNT = 20;
export const KEEP_DAYS = 30;

export const querySchema = z.object({
  type: z.string().trim().min(2).max(100),
  area: z.string().trim().min(2).max(100),
  count: z.number().int().min(1).max(MAX_COUNT),
  service: z.string().trim().max(200).optional().default(""),
});
export type ProspectQuery = z.infer<typeof querySchema>;

export type Prospect = {
  name: string;
  area: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  industry: string | null;
  why: string;
  sources: string[];
  inCrm?: boolean;
  leadId?: string;
};

const nul = (n: number) => z.string().max(n).nullable().optional().transform((v) => (v && v.trim() ? v.trim() : null));
const prospectSchema = z.object({
  name: z.string().trim().min(1).max(200),
  area: nul(200),
  phone: nul(50),
  email: nul(200),
  website: nul(300),
  industry: nul(100),
  why: z.string().trim().max(500),
  sources: z.array(z.string().max(500)).max(5).default([]),
});

const SUBMIT: Anthropic.Tool = {
  name: "submit_prospects",
  description: "Submit the final list of businesses. Call exactly once, when you're done. This ends the search.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      prospects: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            name: { type: "string" },
            area: { type: ["string", "null"], description: "Neighbourhood/street and town." },
            phone: { type: ["string", "null"], description: "Only if found publicly. Never guess." },
            email: { type: ["string", "null"], description: "Only if found publicly. Never guess." },
            website: { type: ["string", "null"], description: "Their own site or main social page, if found." },
            industry: { type: ["string", "null"] },
            why: { type: "string", description: "One line: why they'd need our services, tied to Company facts." },
            sources: { type: "array", items: { type: "string" }, description: "URLs where you found this." },
          },
          required: ["name", "area", "phone", "email", "website", "industry", "why", "sources"],
        },
      },
      note: { type: ["string", "null"], description: "Optional short note to the user, e.g. why fewer were found." },
    },
    required: ["prospects", "note"],
  },
};

const PROMPT = `You are the Prospector for the company's sales team. Find real businesses that match the brief and could need our services.

How to work:
- Use web search and read pages (maps listings, directories, business websites, Facebook/Instagram pages) to find businesses and their public contact details. Search efficiently. If you call web_search from code it returns a JSON string: always "import json" and json.loads(...) it.
- Use read_our_website if you need to check what we offer.
- Use search_leads to check whether a business is already in our CRM; still include it, the app will mark it.
- Only real businesses you found evidence for. Never invent or guess phone numbers, emails, websites or addresses: leave them null.
- Prefer businesses that look like a good fit (e.g. no website, outdated site, no online booking, active but small).
- When you have enough (the number asked, or fewer if that's all you can find), call submit_prospects once. Don't write a long reply.`;

function briefText(q: ProspectQuery) {
  return `Find ${q.count} ${q.type} in ${q.area} that might need our services.${q.service ? ` Focus on: ${q.service}.` : ""}`;
}

export function initialMessages(q: ProspectQuery): Anthropic.MessageParam[] {
  return [{ role: "user", content: briefText(q) }];
}

const ALLOWED = new Set(["search_leads", "read_our_website"]);

async function finish(id: string, workspaceId: string, raw: unknown) {
  const parsed = z.object({ prospects: z.array(z.unknown()).max(50), note: z.string().nullable().optional() }).parse(raw);
  const prospects: Prospect[] = [];
  for (const p of parsed.prospects) {
    const r = prospectSchema.safeParse(p);
    if (r.success) prospects.push(r.data);
  }
  const existing = await prisma.lead.findMany({ where: { workspaceId }, select: { company: true }, take: 10000 });
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const names = existing.map((e) => norm(e.company));
  for (const p of prospects) {
    const n = norm(p.name);
    p.inCrm = names.some((e) => e === n || (n.length > 5 && (e.includes(n) || n.includes(e)) && e.length > 5));
  }
  await prisma.prospectSearch.update({
    where: { id },
    data: { status: "done", results: { prospects, note: parsed.note ?? null }, lockedUntil: null },
  });
}

// Runs one step. Returns quickly if another step holds the lock.
export async function runStep(id: string, ctx: ToolCtx): Promise<void> {
  const now = new Date();
  const claimed = await prisma.prospectSearch.updateMany({
    where: {
      id, workspaceId: ctx.workspaceId, userId: ctx.userId, status: "running",
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
    data: { lockedUntil: new Date(now.getTime() + 58_000) },
  });
  if (claimed.count === 0) return;

  const s = await prisma.prospectSearch.findUniqueOrThrow({ where: { id } });
  const convo = s.messages as unknown as Anthropic.MessageParam[];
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
    prisma.prospectSearch.update({ where: { id }, data: { messages: convo as object, lockedUntil: null, ...data } });

  try {
    while (Date.now() - now.getTime() < STEP_BUDGET_MS) {
      if (convo.length > MAX_MESSAGES) {
        await save({ status: "failed", error: "The search took too many steps. Try a narrower search." });
        return;
      }
      const res = await client.messages.create({
        model: MODEL,
        max_tokens: 8000,
        output_config: { effort: "low" },
        system,
        tools,
        messages: convo,
      });
      convo.push({ role: "assistant", content: res.content });
      if (res.stop_reason === "pause_turn") continue;
      if (res.stop_reason === "refusal") {
        await save({ status: "failed", error: "The assistant couldn't run this search. Try different words." });
        return;
      }
      const submit = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === "submit_prospects");
      if (submit) {
        await save({});
        await finish(id, ctx.workspaceId, submit.input);
        return;
      }
      if (res.stop_reason !== "tool_use") {
        convo.push({ role: "user", content: "Please call submit_prospects now with what you've found." });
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
    console.error("[prospector]", e);
    // Timeouts and busy errors: keep the progress; the next step retries.
    if (e instanceof Anthropic.APIError && (e.status === 400 || e.status === 401 || e.status === 403)) {
      await save({ status: "failed", error: "The search failed. Try again." });
    } else {
      // Drop a half-finished assistant turn so the retry is valid.
      while (convo.length && convo[convo.length - 1].role === "assistant" && convo.length > 1) {
        const last = convo[convo.length - 1];
        if (Array.isArray(last.content) && last.content.some((b) => b.type === "tool_use")) convo.pop();
        else break;
      }
      await save({});
    }
  }
}
