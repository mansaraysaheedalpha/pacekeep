import "server-only";

import type Anthropic from "@anthropic-ai/sdk";
import { revalidatePath } from "next/cache";

import type { Tier } from "@/lib/ai/models";
import type { JobState } from "@/lib/ai/jobs/logic";
import { prisma } from "@/lib/db/prisma";
import { companyFactsBlock } from "@/lib/assistant/facts";
import { runTool, TOOL_DEFS, type ToolAction, type ToolCtx } from "@/lib/assistant/tools";
import { buildAssistantSystem } from "@/lib/assistant/agent";
import * as prospector from "@/lib/assistant/prospector";
import * as research from "@/lib/opportunities/research";

// What each kind of background AI job does. The loop itself is in runner.ts.

export type JobRow = { id: string; workspaceId: string; userId: string; kind: string; input: unknown };

export type ToolRun = { content: string; isError?: boolean; actions?: ToolAction[] };

export type KindSetup = {
  tier: Tier;
  maxTokens: number;
  system: Anthropic.TextBlockParam[];
  tools: Anthropic.Tool[]; // client tools (web search/fetch are added by the runner)
  web: boolean;
  submitTool: string | null; // a tool whose call ends the job
  nudge: string; // sent when the model stops without submitting
  runTool(name: string, input: unknown): Promise<ToolRun>;
};

export type Outcome = { ok: true; result: unknown; notice: Notice } | { ok: false; error: string };
export type Notice = { title: string; body: string; url: string };

export type KindDef = {
  setup(job: JobRow, ctx: ToolCtx): Promise<KindSetup>;
  // Kinds with a submit tool: save the result where the feature keeps it.
  onSubmit?(job: JobRow, input: unknown, state: JobState): Promise<Outcome>;
  // Kinds without: a plain reply ends the job.
  onReply?(job: JobRow, text: string, state: JobState): Promise<Outcome>;
  // Mark the feature's own row failed/cancelled.
  onFail(job: JobRow, error: string): Promise<void>;
  failNotice(job: JobRow): Pick<Notice, "title" | "url">;
};

function inputOf(job: JobRow): Record<string, unknown> {
  return job.input && typeof job.input === "object" ? (job.input as Record<string, unknown>) : {};
}
const str = (v: unknown) => (typeof v === "string" ? v : null);

async function companySystem(prompt: string, workspaceId: string): Promise<Anthropic.TextBlockParam[]> {
  const [facts, ws] = await Promise.all([
    companyFactsBlock(workspaceId),
    prisma.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } }),
  ]);
  return [
    { type: "text", text: prompt },
    { type: "text", text: `Company: ${ws?.name ?? ""}\n\n${facts}`, cache_control: { type: "ephemeral" } },
  ];
}

function limitedRunner(allowed: Set<string>, ctx: ToolCtx) {
  return async (name: string, input: unknown): Promise<ToolRun> => {
    const out = allowed.has(name) ? await runTool(name, input, ctx) : { result: { error: "Not available here." }, isError: true };
    return { content: JSON.stringify(out.result), isError: out.isError };
  };
}

const prospectorKind: KindDef = {
  async setup(job, ctx) {
    return {
      tier: "deep",
      maxTokens: 16000,
      system: await companySystem(prospector.PROMPT, job.workspaceId),
      tools: [...TOOL_DEFS.filter((t) => prospector.ALLOWED.has(t.name)), prospector.SUBMIT],
      web: true,
      submitTool: "submit_prospects",
      nudge: "Please call submit_prospects now with what you've found.",
      runTool: limitedRunner(prospector.ALLOWED, ctx),
    };
  },
  async onSubmit(job, input) {
    const searchId = str(inputOf(job).searchId);
    if (!searchId) return { ok: false, error: "The search is missing." };
    await prospector.finish(searchId, job.workspaceId, input);
    const s = await prisma.prospectSearch.findUnique({ where: { id: searchId }, select: { query: true, results: true } });
    const found = (s?.results as { prospects?: unknown } | null)?.prospects;
    const n = Array.isArray(found) ? found.length : 0;
    const q = (s?.query ?? {}) as { type?: string; area?: string };
    return {
      ok: true,
      result: { searchId, count: n },
      notice: { title: "Prospects ready", body: `Found ${n} ${q.type ?? "businesses"}${q.area ? ` in ${q.area}` : ""}.`, url: "/crm/prospector" },
    };
  },
  async onFail(job, error) {
    const searchId = str(inputOf(job).searchId);
    if (searchId) await prisma.prospectSearch.updateMany({ where: { id: searchId, status: "running" }, data: { status: "failed", error, lockedUntil: null } });
  },
  failNotice: () => ({ title: "Prospect search stopped", url: "/crm/prospector" }),
};

const researchKind: KindDef = {
  async setup(job, ctx) {
    return {
      tier: "deep",
      maxTokens: 16000,
      system: await companySystem(research.PROMPT, job.workspaceId),
      tools: [...TOOL_DEFS.filter((t) => research.ALLOWED.has(t.name)), research.SUBMIT],
      web: true,
      submitTool: "submit_report",
      nudge: "Please call submit_report now with what you've found.",
      runTool: limitedRunner(research.ALLOWED, ctx),
    };
  },
  async onSubmit(job, input, state) {
    const researchId = str(inputOf(job).researchId);
    if (!researchId) return { ok: false, error: "The research is missing." };
    const err = await research.finish(researchId, state.messages, input);
    if (err) return { ok: false, error: err };
    return {
      ok: true,
      result: { researchId },
      notice: { title: "Opportunity research ready", body: "Your market research report is ready.", url: "/crm/opportunities" },
    };
  },
  async onFail(job, error) {
    const researchId = str(inputOf(job).researchId);
    if (researchId)
      await prisma.opportunityResearch.updateMany({ where: { id: researchId, status: "running" }, data: { status: "failed", error, lockedUntil: null } });
  },
  failNotice: () => ({ title: "Opportunity research stopped", url: "/crm/opportunities" }),
};

// A deep assistant turn (research brief, analyst, strategy, or a typed
// request the router sent to DEEP). Same prompt and tools as the chat.
const assistantTurnKind: KindDef = {
  async setup(job, ctx) {
    return {
      tier: "deep",
      maxTokens: 16000,
      system: await buildAssistantSystem(ctx, str(inputOf(job).leadId)),
      tools: TOOL_DEFS,
      web: true,
      submitTool: null,
      nudge: "",
      async runTool(name, input) {
        const out = await runTool(name, input, ctx);
        return { content: JSON.stringify(out.result), isError: out.isError, actions: out.actions };
      },
    };
  },
  async onReply(job, text, state) {
    if ((state.actions ?? []).length) {
      try {
        revalidatePath("/crm", "layout");
      } catch {
        /* outside a request scope */
      }
    }
    const leadId = str(inputOf(job).leadId);
    const reply = text || "Done.";
    return {
      ok: true,
      result: { reply, messages: state.messages, actions: state.actions ?? [] },
      notice: {
        title: "The assistant has finished",
        body: reply.length > 140 ? `${reply.slice(0, 137)}...` : reply,
        url: leadId ? `/crm/${leadId}` : "/crm",
      },
    };
  },
  async onFail() {},
  failNotice: (job) => {
    const leadId = str(inputOf(job).leadId);
    return { title: "The assistant couldn't finish", url: leadId ? `/crm/${leadId}` : "/crm" };
  },
};

export const KINDS: Record<string, KindDef> = {
  prospector: prospectorKind,
  opportunity_research: researchKind,
  assistant_turn: assistantTurnKind,
};
export type JobKind = "prospector" | "opportunity_research" | "assistant_turn";
