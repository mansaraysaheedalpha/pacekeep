import { after, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import Anthropic from "@anthropic-ai/sdk";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { runTool, type ToolAction } from "@/lib/assistant/tools";
import { assistantTools, buildAssistantSystem, plainHistory, stripThinking, trimHistory } from "@/lib/assistant/agent";
import { isPurpose, modelParams, tierForPurpose, type Tier } from "@/lib/ai/models";
import { routeMessage } from "@/lib/ai/router";
import { createJob, jobOrigin, scheduleStep } from "@/lib/ai/jobs/runner";

// The CRM assistant: a sales expert that also operates the CRM for the
// signed-in user. The agent loop runs here (Messages API + our own
// tools); tools only touch the user's workspace. The client keeps the
// conversation and sends it back each turn.
//
// Model routing (lib/ai/models.ts): buttons with a known purpose pick the
// tier directly; a typed message is classified by a tiny Haiku call
// (failure = ACTION). ACTION turns (Sonnet 5.5, low) run here. DEEP turns
// (Opus 5.5, medium: research, strategy, analysis) run as a background job
// with no time limit; the client polls /api/ai/jobs/[id] for the reply.

export const maxDuration = 60;

const MAX_STEPS = 10;

type Body = { messages?: Anthropic.MessageParam[]; context?: { leadId?: string }; purpose?: string };

const TIME_BUDGET_MS = 52_000;
const OUT_OF_TIME = 'I ran out of time for this step. What I\'ve done so far is saved. Say "continue" and I\'ll carry on.';
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "The assistant isn't set up yet (no API key)." }, { status: 503 });
  }

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const messages = stripThinking(Array.isArray(body.messages) ? body.messages : []);
  if (messages.length === 0) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const last = messages[messages.length - 1];
  if (last.role !== "user") return NextResponse.json({ error: "Bad request." }, { status: 400 });
  if (typeof last.content === "string" && last.content.length > 8000) {
    return NextResponse.json({ error: "That message is too long. Keep it under 8,000 characters." }, { status: 400 });
  }
  const trimmed = trimHistory(messages);

  const ctx = { workspaceId: session.workspaceId, userId: session.userId, isAdmin: session.role === "admin" };
  const leadId = body.context?.leadId ? String(body.context.leadId) : null;

  // Pick the tier once; it holds for the whole turn (tool loop included).
  const tier: Tier = isPurpose(body.purpose)
    ? tierForPurpose(body.purpose)
    : typeof last.content === "string"
      ? await routeMessage(last.content)
      : "action";

  if (tier === "deep") {
    const running = await prisma.aiJob.count({
      where: { workspaceId: session.workspaceId, userId: session.userId, kind: "assistant_turn", status: { in: ["queued", "running"] } },
    });
    if (running >= 2) {
      return NextResponse.json({ error: "You already have research running. Wait for it to finish." }, { status: 429 });
    }
    const job = await createJob({
      workspaceId: session.workspaceId,
      userId: session.userId,
      kind: "assistant_turn",
      input: { leadId, purpose: isPurpose(body.purpose) ? body.purpose : null },
      messages: trimmed,
    });
    const origin = jobOrigin(req);
    after(() => scheduleStep(job.id, origin));
    return NextResponse.json({ job: { id: job.id, status: job.status }, tier });
  }

  const system = await buildAssistantSystem(ctx, leadId);
  const client = new Anthropic({ maxRetries: 1 });
  const tools = assistantTools();
  const actions: ToolAction[] = [];
  const convo = [...trimmed];
  const started = Date.now();
  let wrote = false;
  let retriedPlain = false;

  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      // Vercel stops the request at 60s. Leave room to reply; the user can
      // say "continue" and the saved conversation picks up from here.
      const left = TIME_BUDGET_MS - (Date.now() - started);
      if (step > 0 && left < 15_000) {
        if (wrote) revalidatePath("/crm", "layout");
        return NextResponse.json({ messages: convo, reply: OUT_OF_TIME, actions });
      }
      let res: Anthropic.Message;
      try {
        res = await client.messages.create(
          { ...modelParams("action"), max_tokens: 8000, system, tools, messages: convo },
          { timeout: Math.max(10_000, left) },
        );
      } catch (e) {
        // A broken history (e.g. an interrupted tool call) gives a 400.
        // Retry once with a plain-text copy of the chat before giving up.
        if (step === 0 && !retriedPlain && e instanceof Anthropic.BadRequestError) {
          retriedPlain = true;
          const plain = plainHistory(convo);
          convo.length = 0;
          convo.push(...plain);
          step--;
          continue;
        }
        // Out of time or connection lost after doing some work: keep what
        // was done so it isn't repeated, and let the user continue.
        if (step > 0 && (e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.InternalServerError)) {
          if (wrote) revalidatePath("/crm", "layout");
          return NextResponse.json({ messages: convo, reply: OUT_OF_TIME, actions });
        }
        throw e;
      }
      // A reply cut off mid tool call can't be continued; drop the partial call.
      const content =
        res.stop_reason === "max_tokens" ? res.content.filter((b) => b.type !== "tool_use" && b.type !== "server_tool_use") : res.content;
      convo.push({ role: "assistant", content: content.length ? content : [{ type: "text", text: "(cut short)" }] });

      if (res.stop_reason === "refusal") {
        return NextResponse.json({ messages: convo, reply: "I can't help with that one. Try asking another way.", actions });
      }
      // Server tools (web search/fetch) can pause a long turn: resend to continue.
      if (res.stop_reason === "pause_turn") continue;
      if (res.stop_reason !== "tool_use") {
        const reply = res.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        if (wrote) revalidatePath("/crm", "layout");
        const cut = res.stop_reason === "max_tokens" ? '\n\n(My reply was cut short. Say "continue" for the rest.)' : "";
        return NextResponse.json({ messages: convo, reply: (reply || "Done.") + cut, actions });
      }

      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const b of res.content) {
        if (b.type !== "tool_use") continue;
        const out = await runTool(b.name, b.input, ctx);
        if (out.actions?.length) {
          actions.push(...out.actions);
          wrote = true;
        }
        results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(out.result), is_error: out.isError });
      }
      convo.push({ role: "user", content: results });
    }
    if (wrote) revalidatePath("/crm", "layout");
    return NextResponse.json({
      messages: convo,
      reply: "That took more steps than I'm allowed in one go. Here's what I've done so far; ask me to continue.",
      actions,
    });
  } catch (e) {
    console.error("[assistant]", e);
    if (wrote) revalidatePath("/crm", "layout");
    const msg =
      e instanceof Anthropic.RateLimitError || (e instanceof Anthropic.APIError && e.status === 529)
        ? "The assistant is busy right now. Try again in a minute."
        : e instanceof Anthropic.APIConnectionError
          ? "The assistant took too long to answer. Press Retry, or ask for something smaller."
        : e instanceof Anthropic.AuthenticationError
          ? "The assistant's API key isn't working. Ask an admin to check it."
          : e instanceof Anthropic.APIError && e.status === 400
            ? `The assistant rejected this request. Start a new chat. (${e.message.slice(0, 200)})`
            : "The assistant couldn't reply. Try again.";
    return NextResponse.json({ error: msg, actions }, { status: 502 });
  }
}
