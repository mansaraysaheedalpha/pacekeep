import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { Prisma } from "@prisma/client";

import { modelParams } from "@/lib/ai/models";
import {
  ACTIVE,
  budget,
  CALL_TIMEOUT_MS,
  countWebSearches,
  dropDanglingToolTurn,
  initialState,
  isStalled,
  jobSecret,
  LOCK_MS,
  MAX_WEB_SEARCHES,
  nextAction,
  searchesLeft,
  SLICE_BUDGET_MS,
  stepToken,
  stripThinking,
  usableContent,
  type JobState,
} from "@/lib/ai/jobs/logic";
import { KINDS, type JobKind, type JobRow, type Notice } from "@/lib/ai/jobs/kinds";
import { prisma } from "@/lib/db/prisma";
import { dispatchPushForNotifications } from "@/lib/notifications/push";
import type { ToolAction } from "@/lib/assistant/tools";
import { plainHistory } from "@/lib/assistant/agent";

// Background AI jobs: deep work with no time limit.
//
// Vercel stops one function invocation at maxDuration (300s here), so a job
// runs in slices. Each slice (POST /api/ai/jobs/[id]/step, authenticated by
// an HMAC of the job id keyed by AUTH_SECRET) claims a lock, makes model
// calls for up to SLICE_BUDGET_MS, saves the conversation in ai_jobs.state,
// and, if not finished, calls the step endpoint again (from after()), which
// starts a fresh invocation. Total time is unlimited; only cost is capped
// (MAX_WEB_SEARCHES, MAX_MODEL_CALLS in logic.ts). If a chained request is
// lost, the next status poll re-schedules the job.

const MAX_ERRORS = 4;
// Leave ~15s of the 300s invocation for saving and scheduling the next step.
const SLICE_HARD_MS = 285_000;

type State = JobState & { errors?: number; wrapUpSent?: boolean; plainRetried?: boolean; toolsKey?: string; thinkingStripped?: boolean };

export async function createJob(opts: {
  workspaceId: string;
  userId: string;
  kind: JobKind;
  input: Record<string, unknown>;
  messages: Anthropic.MessageParam[];
}) {
  return prisma.aiJob.create({
    data: {
      workspaceId: opts.workspaceId,
      userId: opts.userId,
      kind: opts.kind,
      input: opts.input as Prisma.InputJsonValue,
      state: initialState(opts.messages) as unknown as Prisma.InputJsonValue,
    },
    select: { id: true, status: true },
  });
}

/** Where step requests go. Prefer a configured URL; else the caller's origin. */
export function jobOrigin(req: Request): string {
  // Only an explicit override: AUTH_URL may point at another host.
  const env = process.env.AI_JOBS_ORIGIN;
  if (env) {
    try {
      return new URL(env).origin;
    } catch {
      /* fall through */
    }
  }
  return new URL(req.url).origin;
}

/** Starts a fresh invocation of the step endpoint. Returns once it's accepted. */
export async function scheduleStep(jobId: string, origin: string): Promise<void> {
  const secret = jobSecret();
  if (!secret) {
    console.error("[ai-jobs] AUTH_SECRET is not set; can't schedule steps");
    return;
  }
  const headers: Record<string, string> = { "x-ai-job-token": stepToken(jobId, secret) };
  // Preview deployments behind Vercel deployment protection.
  if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) headers["x-vercel-protection-bypass"] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  try {
    const res = await fetch(`${origin}/api/ai/jobs/${jobId}/step`, { method: "POST", headers, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) console.error("[ai-jobs] step request failed", jobId, res.status);
  } catch (e) {
    console.error("[ai-jobs] step request failed", jobId, e);
  }
}

function appendUserText(messages: Anthropic.MessageParam[], text: string) {
  const last = messages[messages.length - 1];
  if (last?.role === "user") {
    const blocks: Anthropic.ContentBlockParam[] = typeof last.content === "string" ? [{ type: "text", text: last.content }] : [...last.content];
    blocks.push({ type: "text", text });
    last.content = blocks;
  } else {
    messages.push({ role: "user", content: text });
  }
}

async function notify(job: JobRow, notice: Notice, ok: boolean) {
  try {
    const n = await prisma.notification.create({
      data: {
        workspaceId: job.workspaceId,
        userId: job.userId,
        kind: "ai_job_done",
        payload: { jobId: job.id, jobKind: job.kind, ok, title: notice.title, body: notice.body, url: notice.url },
      },
    });
    await dispatchPushForNotifications([n]);
  } catch (e) {
    console.error("[ai-jobs] notify", e);
  }
}

async function failJob(job: JobRow, state: State, error: string) {
  const r = await prisma.aiJob.updateMany({
    where: { id: job.id, status: { in: ACTIVE } },
    data: { status: "failed", error, state: state as unknown as Prisma.InputJsonValue, lockedUntil: null, finishedAt: new Date() },
  });
  if (r.count === 0) return;
  await KINDS[job.kind]?.onFail(job, error).catch((e) => console.error("[ai-jobs] onFail", e));
  const n = KINDS[job.kind]?.failNotice(job) ?? { title: "AI task stopped", url: "/" };
  await notify(job, { ...n, body: error }, false);
}

export async function cancelJob(jobId: string, workspaceId: string): Promise<boolean> {
  const job = await prisma.aiJob.findFirst({ where: { id: jobId, workspaceId } });
  if (!job) return false;
  const r = await prisma.aiJob.updateMany({
    where: { id: jobId, workspaceId, status: { in: ACTIVE } },
    data: { status: "cancelled", error: "Cancelled.", finishedAt: new Date(), lockedUntil: null },
  });
  if (r.count > 0) await KINDS[job.kind]?.onFail(job, "Cancelled.").catch(() => {});
  return true;
}

/**
 * Runs one slice of a job. Returns "more" if it should be scheduled again,
 * "busy" if another slice holds the lock, "stopped" when finished.
 */
export async function runSlice(jobId: string): Promise<"more" | "busy" | "stopped"> {
  const started = Date.now();
  const now = new Date(started);
  const claimed = await prisma.aiJob.updateMany({
    where: { id: jobId, status: { in: ACTIVE }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
    data: { status: "running", lockedUntil: new Date(started + LOCK_MS), steps: { increment: 1 } },
  });
  if (claimed.count === 0) return "busy";

  const job = await prisma.aiJob.findUniqueOrThrow({ where: { id: jobId } });
  const state = job.state as unknown as State;
  const kind = KINDS[job.kind];
  if (!kind) {
    await failJob(job, state, "Unknown job type.");
    return "stopped";
  }
  const member = await prisma.workspaceMember.findFirst({
    where: { workspaceId: job.workspaceId, userId: job.userId },
    select: { role: true },
  });
  if (!member) {
    await failJob(job, state, "You're no longer in this workspace.");
    return "stopped";
  }
  const ctx = { workspaceId: job.workspaceId, userId: job.userId, isAdmin: member.role === "admin" };

  // Saves progress unless the job was cancelled meanwhile.
  const save = () =>
    prisma.aiJob.updateMany({
      where: { id: jobId, status: "running" },
      data: { state: state as unknown as Prisma.InputJsonValue, lockedUntil: null },
    });
  const done = async (result: unknown, notice: Notice) => {
    const r = await prisma.aiJob.updateMany({
      where: { id: jobId, status: "running" },
      data: {
        status: "done",
        result: result as Prisma.InputJsonValue,
        state: state as unknown as Prisma.InputJsonValue,
        lockedUntil: null,
        finishedAt: new Date(),
      },
    });
    if (r.count) await notify(job, notice, true);
  };

  try {
    const setup = await kind.setup(job, ctx);
    // No SDK retries: a failed call is retried by the next slice.
    const client = new Anthropic({ maxRetries: 0 });

    while (Date.now() - started < SLICE_BUDGET_MS) {
      const cur = await prisma.aiJob.findUnique({ where: { id: jobId }, select: { status: true } });
      if (cur?.status !== "running") return "stopped";

      const b = budget(state);
      if (b === "exhausted") {
        await failJob(job, state, "This hit the cost limit before finishing. Try a narrower request.");
        return "stopped";
      }
      const left = searchesLeft(state);
      const useWeb = setup.web && b === "ok" && left > 0;
      if (!useWeb && !state.wrapUpSent && (b !== "ok" || left === 0)) {
        appendUserText(
          state.messages,
          setup.submitTool
            ? `You've reached the research limit. Call ${setup.submitTool} now with what you've found.`
            : "You've reached the research limit. Give your best answer now from what you've found, and say what you couldn't check.",
        );
        state.wrapUpSent = true;
      }
      const tools: Anthropic.ToolUnion[] = [
        ...setup.tools,
        ...(useWeb
          ? ([
              // Fixed max_uses: the tool list must stay identical between calls
              // (thinking blocks are bound to it). The job total is enforced by
              // dropping web tools once the budget is spent.
              { type: "web_search_20260209", name: "web_search", max_uses: MAX_WEB_SEARCHES },
              { type: "web_fetch_20260209", name: "web_fetch", max_content_tokens: 20000 },
            ] as Anthropic.ToolUnion[])
          : []),
      ];
      // If the tool list changed (e.g. web tools dropped for the wrap-up),
      // earlier thinking blocks are no longer valid: remove them.
      const toolsKey = tools.map((t) => t.name).join(",");
      if (state.toolsKey && state.toolsKey !== toolsKey) stripThinking(state.messages);
      state.toolsKey = toolsKey;
      const res = await client.messages.create(
        { ...modelParams(setup.tier), max_tokens: setup.maxTokens, system: setup.system, tools, messages: state.messages },
        { timeout: Math.min(CALL_TIMEOUT_MS, Math.max(20_000, SLICE_HARD_MS - (Date.now() - started))) },
      );
      state.modelCalls += 1;
      state.webSearches += countWebSearches(res);
      state.errors = 0;
      state.messages.push({ role: "assistant", content: usableContent(res) });

      const next = nextAction(res, setup.submitTool);
      if (next.type === "refused") {
        await failJob(job, state, "The AI couldn't do this one. Try different words.");
        return "stopped";
      }
      if (next.type === "resend") continue;
      if (next.type === "submit") {
        const out = await kind.onSubmit!(job, next.input, state);
        if (out.ok) await done(out.result, out.notice);
        else await failJob(job, state, out.error);
        return "stopped";
      }
      if (next.type === "end_turn") {
        if (kind.onReply) {
          const cut = res.stop_reason === "max_tokens" ? '\n\n(My reply was cut short. Say "continue" for the rest.)' : "";
          const out = await kind.onReply(job, next.text + cut, state);
          if (out.ok) await done(out.result, out.notice);
          else await failJob(job, state, out.error);
          return "stopped";
        }
        appendUserText(state.messages, setup.nudge);
        continue;
      }
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const call of next.calls) {
        if (call.name === setup.submitTool) continue;
        const out = await setup.runTool(call.name, call.input);
        if (out.actions?.length) state.actions = [...(state.actions ?? []), ...(out.actions as ToolAction[])];
        results.push({ type: "tool_result", tool_use_id: call.id, content: out.content, is_error: out.isError });
      }
      state.messages.push({ role: "user", content: results });
      // Persist after each round so a crash loses little.
      await save();
      await prisma.aiJob.updateMany({ where: { id: jobId, status: "running" }, data: { lockedUntil: new Date(Date.now() + LOCK_MS) } });
    }
    await save();
    return "more";
  } catch (e) {
    console.error("[ai-jobs]", jobId, e);
    // A broken chat history (e.g. an interrupted tool call) gives a 400 on
    // the first call. Retry once with a text-only copy of the chat.
    if (e instanceof Anthropic.BadRequestError && state.modelCalls === 0 && !state.plainRetried) {
      state.plainRetried = true;
      const plain = plainHistory(state.messages);
      state.messages.length = 0;
      state.messages.push(...plain);
      await save();
      return "more";
    }
    // Thinking made under an earlier prefix (e.g. another slice's setup): drop it and go on.
    if (e instanceof Anthropic.BadRequestError && /thinking/i.test(e.message) && !state.thinkingStripped) {
      state.thinkingStripped = true;
      stripThinking(state.messages);
      await save();
      return "more";
    }
    if (e instanceof Anthropic.APIError && (e.status === 400 || e.status === 401 || e.status === 403 || e.status === 404)) {
      // Keep the service's own message (no secrets in it) so failures can be diagnosed.
      const detail = e.message.replace(/\s+/g, " ").slice(0, 300);
      await failJob(job, state, `The AI request failed. Try again. (${e.status}: ${detail})`);
      return "stopped";
    }
    // Timeouts, overload, connection errors: keep progress and retry.
    state.errors = (state.errors ?? 0) + 1;
    if (state.errors > MAX_ERRORS) {
      await failJob(job, state, "The AI kept failing. Try again later.");
      return "stopped";
    }
    dropDanglingToolTurn(state.messages);
    await save();
    return "more";
  }
}

/** Runs a slice and, if there's more to do, schedules the next invocation. */
export async function runAndChain(jobId: string, origin: string): Promise<void> {
  const r = await runSlice(jobId);
  if (r === "more") await scheduleStep(jobId, origin);
}

/**
 * The job behind a feature row (prospect search, opportunity research).
 * Rows started before jobs existed get one here, from their saved messages.
 */
export async function jobForRow(opts: {
  kind: "prospector" | "opportunity_research";
  key: "searchId" | "researchId";
  row: { id: string; workspaceId: string; userId: string; status: string; messages: unknown };
}): Promise<{ id: string; status: string; stalled: boolean } | null> {
  const job = await prisma.aiJob.findFirst({
    where: { workspaceId: opts.row.workspaceId, kind: opts.kind, input: { path: [opts.key], equals: opts.row.id } },
    orderBy: { createdAt: "desc" },
  });
  if (job) return { id: job.id, status: job.status, stalled: isStalled(job, new Date()) };
  if (opts.row.status !== "running") return null;
  const created = await createJob({
    workspaceId: opts.row.workspaceId,
    userId: opts.row.userId,
    kind: opts.kind,
    input: { [opts.key]: opts.row.id },
    messages: (opts.row.messages as Anthropic.MessageParam[]) ?? [],
  });
  return { id: created.id, status: created.status, stalled: true };
}
