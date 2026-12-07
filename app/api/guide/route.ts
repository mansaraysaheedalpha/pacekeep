import { NextResponse } from "next/server";
import { modelParams } from "@/lib/ai/models";
import Anthropic from "@anthropic-ai/sdk";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { companyFactsBlock } from "@/lib/assistant/facts";
import { KNOWLEDGE } from "@/lib/guide/knowledge";
import { curriculum, isKnownTopic, nextTopic } from "@/lib/guide/logic";
import { TOPICS, TOOL_LABEL } from "@/lib/guide/topics";

// The Guide: an onboarding tutor that teaches how to use Pacekeep, one
// small topic per turn. It has no CRM tools and can't change any data;
// its only tools read topic text and record the learner's progress.
// Same client setup, model, time budget and error handling as the
// sales assistant (app/api/assistant/route.ts).

export const maxDuration = 60;

const MAX_STEPS = 6;
const MAX_MESSAGES = 60;
const KEEP_MESSAGES = 40;
const MAX_HISTORY_CHARS = 300_000;
const TIME_BUDGET_MS = 52_000;
const OUT_OF_TIME = 'I ran out of time for this step. Say "continue" and I\'ll carry on.';

const BASE_PROMPT = `You are the Guide inside Pacekeep, the company's internal app. You are a patient, friendly tutor for people who have never used it, mostly new Sales Officers.

How you teach:
- At the very start of a new conversation, greet them in one line and ask two quick things: their role (e.g. Sales Officer, manager, engineer) and whether they've used a CRM or similar app before. Then suggest where to start.
- Teach ONE small topic per turn. Keep it phone-sized: a few short lines or bullets, the words that appear on screen, and where to tap ("Sales → Find prospects"). Never dump a whole topic or several topics at once; split a big topic over two or three turns.
- End every turn with either a quick check question ("Where would you log a call you just had?") or a short choice of what to learn next (2-3 options, usually including the suggested next topic).
- Adapt: if they answer well or say they know it, move faster; if they're unsure, explain again more simply with an example. Answer their own questions directly, then return to the path.
- Explain the AI helpers carefully: what they're good for, how to ask, and their limits (the AI drafts; people send, approve prices and status changes; changes can be undone).
- Encourage the good habits: log every touchpoint, always set the next follow-up, research before outreach, sell outcomes, keep Company facts current.

Using your knowledge:
- The curriculum below lists every topic. Before teaching a topic, call read_topic with its id and teach only from that text. Never invent screens, buttons or features. If something isn't in the topics, say you're not sure and suggest asking their manager.
- When the learner has understood a topic (they answered the check question reasonably, or clearly already know it), call mark_topic_done with its id. Don't mark topics they haven't covered.
- If the user asks to learn a specific topic, teach that one even if earlier topics aren't done.

Limits: you can't change anything in the app or see their data (leads, tasks). For real work, point them to the screen, or in Sales to the green "Ask" button (the sales assistant). Never claim you did something in the app.

Style: warm, plain English, short sentences, no jargon. Use **bold** sparingly for button names.`;

const TOOLS: Anthropic.Tool[] = [
  {
    name: "read_topic",
    description: "Read the teaching text for one curriculum topic. Call before teaching a topic.",
    input_schema: { type: "object", properties: { id: { type: "string", description: "Topic id from the curriculum" } }, required: ["id"] },
  },
  {
    name: "mark_topic_done",
    description: "Record that the learner has understood a topic.",
    input_schema: { type: "object", properties: { id: { type: "string", description: "Topic id from the curriculum" } }, required: ["id"] },
  },
];

type Body = { messages?: Anthropic.MessageParam[] };

// Long chats: keep the most recent part, cutting only at a plain user message.
function trimHistory(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  const size = (ms: Anthropic.MessageParam[]) => JSON.stringify(ms).length;
  if (messages.length <= MAX_MESSAGES && size(messages) <= MAX_HISTORY_CHARS) return messages;
  for (let i = 1; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== "user" || typeof m.content !== "string") continue;
    const rest = messages.slice(i);
    if (rest.length <= KEEP_MESSAGES && size(rest) <= MAX_HISTORY_CHARS) {
      return [{ role: "user", content: `(Earlier parts of this chat were trimmed.)\n\n${m.content}` }, ...rest.slice(1)];
    }
  }
  return [messages[messages.length - 1]];
}

// Text-only copy of a chat (drops tool calls and results).
function plainHistory(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  for (const m of messages) {
    const text =
      typeof m.content === "string"
        ? m.content
        : m.content
            .filter((b): b is Anthropic.TextBlockParam => b.type === "text")
            .map((b) => b.text)
            .join("\n");
    if (!text.trim()) continue;
    const prev = out[out.length - 1];
    if (prev && prev.role === m.role) prev.content = `${prev.content as string}\n\n${text}`;
    else out.push({ role: m.role, content: text });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "The Guide isn't set up yet (no API key)." }, { status: 503 });
  }

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  // Drop thinking blocks from earlier turns (signed against old context).
  const messages = (Array.isArray(body.messages) ? body.messages : [])
    .map((m) =>
      m.role === "assistant" && Array.isArray(m.content)
        ? { ...m, content: m.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking") }
        : m,
    )
    .filter((m) => !(Array.isArray(m.content) && m.content.length === 0));
  if (messages.length === 0) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const last = messages[messages.length - 1];
  if (last.role !== "user") return NextResponse.json({ error: "Bad request." }, { status: 400 });
  if (typeof last.content === "string" && last.content.length > 4000) {
    return NextResponse.json({ error: "That message is too long. Keep it under 4,000 characters." }, { status: 400 });
  }
  const trimmed = trimHistory(messages);

  const where = { workspaceId: session.workspaceId, userId: session.userId };
  const [user, rows, knowledge] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } }),
    prisma.guideProgress.findMany({ where, select: { topicId: true } }),
    companyFactsBlock(session.workspaceId),
  ]);
  const done = new Set(rows.map((r) => r.topicId));

  const manifest = curriculum(TOPICS)
    .map((t) => `- ${t.id} [${TOOL_LABEL[t.tool]}] ${t.title}: ${t.summary}${t.prerequisites.length ? ` (after: ${t.prerequisites.join(", ")})` : ""}`)
    .join("\n");
  const learnerState = () => {
    const next = nextTopic(TOPICS, done);
    return `Learner: ${user?.name ?? "a new member"}, ${session.role === "admin" ? "a workspace admin" : "not an admin"}. Topics done: ${
      done.size ? [...done].join(", ") : "none yet"
    }. Suggested next topic: ${next ? next.id : "all done (offer a recap or questions)"}.`;
  };

  const system: Anthropic.TextBlockParam[] = [
    { type: "text", text: BASE_PROMPT },
    { type: "text", text: `Curriculum (in teaching order):\n${manifest}`, cache_control: { type: "ephemeral" } },
    { type: "text", text: learnerState() },
    { type: "text", text: knowledge },
  ];

  const client = new Anthropic({ maxRetries: 1 });
  const convo = [...trimmed];
  const completed: string[] = [];
  const started = Date.now();
  let retriedPlain = false;

  async function runTool(name: string, input: unknown): Promise<{ result: unknown; isError?: boolean }> {
    const id = String((input as { id?: unknown })?.id ?? "");
    if (!isKnownTopic(TOPICS, id)) return { result: { error: `Unknown topic "${id}". Use an id from the curriculum.` }, isError: true };
    if (name === "read_topic") return { result: KNOWLEDGE[id] ?? "No text for this topic yet." };
    if (name === "mark_topic_done") {
      await prisma.guideProgress.upsert({
        where: { workspaceId_userId_topicId: { ...where, topicId: id } },
        create: { ...where, topicId: id },
        update: {},
      });
      if (!done.has(id)) completed.push(id);
      done.add(id);
      const next = nextTopic(TOPICS, done);
      return { result: { ok: true, suggestedNext: next?.id ?? null } };
    }
    return { result: { error: "Unknown tool." }, isError: true };
  }

  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const left = TIME_BUDGET_MS - (Date.now() - started);
      if (step > 0 && left < 15_000) return NextResponse.json({ messages: convo, reply: OUT_OF_TIME, completed });
      let res: Anthropic.Message;
      try {
        res = await client.messages.create(
          { ...modelParams("action"), max_tokens: 4000, system, tools: TOOLS, messages: convo },
          { timeout: Math.max(10_000, left) },
        );
      } catch (e) {
        if (step === 0 && !retriedPlain && e instanceof Anthropic.BadRequestError) {
          retriedPlain = true;
          const plain = plainHistory(convo);
          convo.length = 0;
          convo.push(...plain);
          step--;
          continue;
        }
        if (step > 0 && (e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.InternalServerError)) {
          return NextResponse.json({ messages: convo, reply: OUT_OF_TIME, completed });
        }
        throw e;
      }
      const content = res.stop_reason === "max_tokens" ? res.content.filter((b) => b.type !== "tool_use") : res.content;
      convo.push({ role: "assistant", content: content.length ? content : [{ type: "text", text: "(cut short)" }] });

      if (res.stop_reason === "refusal") {
        return NextResponse.json({ messages: convo, reply: "I can't help with that one. Try asking another way.", completed });
      }
      if (res.stop_reason !== "tool_use") {
        const reply = res.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        const cut = res.stop_reason === "max_tokens" ? '\n\n(My reply was cut short. Say "continue" for the rest.)' : "";
        return NextResponse.json({ messages: convo, reply: (reply || "Shall we carry on?") + cut, completed });
      }

      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const b of res.content) {
        if (b.type !== "tool_use") continue;
        const out = await runTool(b.name, b.input);
        results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(out.result), is_error: out.isError });
      }
      convo.push({ role: "user", content: results });
    }
    return NextResponse.json({ messages: convo, reply: 'Say "continue" and I\'ll carry on.', completed });
  } catch (e) {
    console.error("[guide]", e);
    const msg =
      e instanceof Anthropic.RateLimitError || (e instanceof Anthropic.APIError && e.status === 529)
        ? "The Guide is busy right now. Try again in a minute."
        : e instanceof Anthropic.APIConnectionError
          ? "The Guide took too long to answer. Press Retry."
          : e instanceof Anthropic.AuthenticationError
            ? "The Guide's API key isn't working. Ask an admin to check it."
            : e instanceof Anthropic.APIError && e.status === 400
              ? `The Guide rejected this request. Start over. (${e.message.slice(0, 200)})`
              : "The Guide couldn't reply. Try again.";
    return NextResponse.json({ error: msg, completed }, { status: 502 });
  }
}
