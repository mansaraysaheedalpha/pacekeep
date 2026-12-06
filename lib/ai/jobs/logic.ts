// Pure parts of the background AI job runner (no DB, no network), so
// they can be unit tested. See lib/ai/jobs/runner.ts.

import { createHmac, timingSafeEqual } from "node:crypto";

import type Anthropic from "@anthropic-ai/sdk";

// Cost guards per job. There is deliberately NO time limit: a job keeps
// going across function invocations until it finishes or hits these.
export const MAX_WEB_SEARCHES = 40;
export const MAX_MODEL_CALLS = 30;
// After the model-call cap we allow a few more calls (no web tools) so the
// model can submit what it has; past this the job fails.
export const WRAP_UP_CALLS = 3;

// One slice runs inside one function invocation. The step route sets
// maxDuration = 300 (Vercel's max on the Hobby plan with Fluid compute).
export const STEP_MAX_DURATION_S = 300;
// Stop starting new model calls after this long in a slice...
export const SLICE_BUDGET_MS = 200_000;
// ...and give each call at most this long (fits inside 300s with margin).
export const CALL_TIMEOUT_MS = 85_000;
// A slice holds the job lock this long; a crashed slice frees it then.
export const LOCK_MS = 290_000;
// If a running job hasn't been touched for this long, a status poll
// re-schedules it (e.g. the chained request was lost).
export const STALL_MS = 330_000;
/** A queued job that no slice has picked up for this long gets kicked. */
export const QUEUED_STALL_MS = 15_000;

/** The step-token secret. NextAuth v5 reads AUTH_SECRET; older setups use NEXTAUTH_SECRET. */
export function jobSecret(): string | undefined {
  return process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || undefined;
}

export type JobStatus = "queued" | "running" | "done" | "failed" | "cancelled";
export const ACTIVE: JobStatus[] = ["queued", "running"];

export type JobState = {
  messages: Anthropic.MessageParam[];
  webSearches: number;
  modelCalls: number;
  // Assistant turns: undo actions collected while the job ran.
  actions?: unknown[];
};

export function initialState(messages: Anthropic.MessageParam[]): JobState {
  return { messages, webSearches: 0, modelCalls: 0, actions: [] };
}

/** Web searches done in one response (server tool calls named web_search). */
export function countWebSearches(res: Pick<Anthropic.Message, "content" | "usage">): number {
  const fromUsage = res.usage?.server_tool_use?.web_search_requests;
  if (typeof fromUsage === "number") return fromUsage;
  return res.content.filter((b) => b.type === "server_tool_use" && b.name === "web_search").length;
}

/** How many web searches the next call may make (0 = drop web tools). */
export function searchesLeft(state: JobState): number {
  return Math.max(0, MAX_WEB_SEARCHES - state.webSearches);
}

export type Budget = "ok" | "wrap_up" | "exhausted";

/** Model-call budget: normal, "submit what you have now", or over. */
export function budget(state: JobState): Budget {
  if (state.modelCalls < MAX_MODEL_CALLS) return "ok";
  if (state.modelCalls < MAX_MODEL_CALLS + WRAP_UP_CALLS) return "wrap_up";
  return "exhausted";
}

export type Next =
  | { type: "resend" } // pause_turn: send the conversation again
  | { type: "refused" }
  | { type: "submit"; input: unknown } // the kind's submit tool was called
  | { type: "end_turn"; text: string } // plain reply, no tools
  | { type: "tools"; calls: Anthropic.ToolUseBlock[] };

/** What to do after one model response. */
export function nextAction(res: Pick<Anthropic.Message, "content" | "stop_reason">, submitTool: string | null): Next {
  if (res.stop_reason === "refusal") return { type: "refused" };
  if (submitTool) {
    const s = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === submitTool);
    if (s) return { type: "submit", input: s.input };
  }
  if (res.stop_reason === "pause_turn") return { type: "resend" };
  const calls = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
  if (res.stop_reason === "tool_use" && calls.length) return { type: "tools", calls };
  const text = res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  return { type: "end_turn", text };
}

/** A reply cut off by max_tokens can't carry a half-written tool call. */
export function usableContent(res: Pick<Anthropic.Message, "content" | "stop_reason">): Anthropic.ContentBlockParam[] {
  const content =
    res.stop_reason === "max_tokens"
      ? res.content.filter((b) => b.type !== "tool_use" && b.type !== "server_tool_use")
      : res.content;
  return (content.length ? content : [{ type: "text", text: "(no reply)" }]) as Anthropic.ContentBlockParam[];
}

/**
 * Remove thinking blocks from earlier assistant turns. A thinking block is
 * bound to the exact request prefix (system + tools) it was made under; if
 * the tools change between calls, the API rejects the old blocks.
 */
export function stripThinking(messages: Anthropic.MessageParam[]): void {
  for (const m of messages) {
    if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
    const kept = m.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking");
    m.content = kept.length ? kept : [{ type: "text", text: "(no reply)" }];
  }
}

/** After a transient failure, drop a trailing assistant turn with unanswered tool calls. */
export function dropDanglingToolTurn(messages: Anthropic.MessageParam[]): void {
  while (messages.length > 1) {
    const last = messages[messages.length - 1];
    if (last.role === "assistant" && Array.isArray(last.content) && last.content.some((b) => b.type === "tool_use")) messages.pop();
    else break;
  }
}

// Step requests are authenticated with an HMAC of the job id keyed by
// AUTH_SECRET. Only the server can make one; user input never counts.
export function stepToken(jobId: string, secret: string): string {
  return createHmac("sha256", `ai-job-step:${secret}`).update(jobId).digest("hex");
}

export function verifyStepToken(jobId: string, token: string | null, secret: string | undefined): boolean {
  if (!secret || !token) return false;
  const want = Buffer.from(stepToken(jobId, secret), "utf8");
  const got = Buffer.from(token, "utf8");
  return want.length === got.length && timingSafeEqual(want, got);
}

/** A running job nobody has touched for a while needs a new step. */
export function isStalled(job: { status: string; updatedAt: Date; lockedUntil: Date | null }, now: Date): boolean {
  if (!ACTIVE.includes(job.status as JobStatus)) return false;
  if (job.lockedUntil && job.lockedUntil > now) return false;
  const idle = now.getTime() - job.updatedAt.getTime();
  if (job.status === "queued") return idle > QUEUED_STALL_MS;
  return idle > STALL_MS;
}
