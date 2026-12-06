import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";

import {
  budget,
  countWebSearches,
  dropDanglingToolTurn,
  initialState,
  isStalled,
  MAX_MODEL_CALLS,
  MAX_WEB_SEARCHES,
  nextAction,
  searchesLeft,
  STALL_MS,
  stepToken,
  usableContent,
  verifyStepToken,
  WRAP_UP_CALLS,
} from "@/lib/ai/jobs/logic";

type Res = Pick<Anthropic.Message, "content" | "stop_reason" | "usage">;
const res = (content: unknown[], stop_reason: Anthropic.Message["stop_reason"], usage: unknown = {}): Res =>
  ({ content, stop_reason, usage }) as unknown as Res;

const toolUse = (name: string, id = "t1") => ({ type: "tool_use", id, name, input: { a: 1 } });

describe("nextAction", () => {
  it("resends on pause_turn", () => {
    expect(nextAction(res([{ type: "text", text: "..." }], "pause_turn"), null)).toEqual({ type: "resend" });
  });
  it("finishes when the submit tool is called, even alongside other tools", () => {
    const n = nextAction(res([toolUse("search_leads", "a"), toolUse("submit_prospects", "b")], "tool_use"), "submit_prospects");
    expect(n).toEqual({ type: "submit", input: { a: 1 } });
  });
  it("runs client tools", () => {
    const n = nextAction(res([toolUse("search_leads")], "tool_use"), "submit_prospects");
    expect(n.type).toBe("tools");
  });
  it("returns the reply text on end_turn", () => {
    const n = nextAction(res([{ type: "text", text: "Hello" }, { type: "text", text: "there" }], "end_turn"), null);
    expect(n).toEqual({ type: "end_turn", text: "Hello\nthere" });
  });
  it("reports refusals", () => {
    expect(nextAction(res([], "refusal"), "x")).toEqual({ type: "refused" });
  });
});

describe("cost guards", () => {
  it("counts web searches from usage, else from blocks", () => {
    expect(countWebSearches(res([], "end_turn", { server_tool_use: { web_search_requests: 3 } }))).toBe(3);
    expect(
      countWebSearches(res([{ type: "server_tool_use", name: "web_search" }, { type: "server_tool_use", name: "web_fetch" }], "end_turn", {})),
    ).toBe(1);
  });
  it("limits searches", () => {
    const s = initialState([]);
    expect(searchesLeft(s)).toBe(MAX_WEB_SEARCHES);
    s.webSearches = MAX_WEB_SEARCHES + 2;
    expect(searchesLeft(s)).toBe(0);
  });
  it("model calls: ok, then wrap up, then exhausted", () => {
    const s = initialState([]);
    expect(budget(s)).toBe("ok");
    s.modelCalls = MAX_MODEL_CALLS;
    expect(budget(s)).toBe("wrap_up");
    s.modelCalls = MAX_MODEL_CALLS + WRAP_UP_CALLS;
    expect(budget(s)).toBe("exhausted");
  });
  it("uses generous limits", () => {
    expect(MAX_WEB_SEARCHES).toBe(40);
    expect(MAX_MODEL_CALLS).toBe(30);
  });
});

describe("conversation repair", () => {
  it("drops a half-written tool call when cut off", () => {
    const c = usableContent(res([{ type: "text", text: "a" }, toolUse("x")], "max_tokens"));
    expect(c).toEqual([{ type: "text", text: "a" }]);
  });
  it("never sends an empty assistant turn", () => {
    expect(usableContent(res([], "end_turn"))).toEqual([{ type: "text", text: "(no reply)" }]);
  });
  it("drops a trailing unanswered tool turn", () => {
    const m: Anthropic.MessageParam[] = [
      { role: "user", content: "hi" },
      { role: "assistant", content: [toolUse("x")] as Anthropic.ContentBlockParam[] },
    ];
    dropDanglingToolTurn(m);
    expect(m).toHaveLength(1);
  });
});

describe("step token", () => {
  it("accepts only the HMAC for this job and secret", () => {
    const t = stepToken("job1", "secret");
    expect(verifyStepToken("job1", t, "secret")).toBe(true);
    expect(verifyStepToken("job2", t, "secret")).toBe(false);
    expect(verifyStepToken("job1", t, "other")).toBe(false);
    expect(verifyStepToken("job1", null, "secret")).toBe(false);
    expect(verifyStepToken("job1", "x", "secret")).toBe(false);
    expect(verifyStepToken("job1", t, undefined)).toBe(false);
  });
});

describe("stall detection", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const old = new Date(now.getTime() - STALL_MS - 1000);
  it("flags an untouched running job", () => {
    expect(isStalled({ status: "running", updatedAt: old, lockedUntil: null }, now)).toBe(true);
  });
  it("ignores locked, recent or finished jobs", () => {
    expect(isStalled({ status: "running", updatedAt: old, lockedUntil: new Date(now.getTime() + 1000) }, now)).toBe(false);
    expect(isStalled({ status: "running", updatedAt: now, lockedUntil: null }, now)).toBe(false);
    expect(isStalled({ status: "done", updatedAt: old, lockedUntil: null }, now)).toBe(false);
    // A queued job nobody picked up is kicked after 15s, not 330s.
    expect(isStalled({ status: "queued", updatedAt: new Date(now.getTime() - 20_000), lockedUntil: null }, now)).toBe(true);
    expect(isStalled({ status: "queued", updatedAt: new Date(now.getTime() - 5_000), lockedUntil: null }, now)).toBe(false);
  });
});

describe("stripThinking", () => {
  it("removes thinking blocks and keeps the rest", async () => {
    const { stripThinking } = await import("@/lib/ai/jobs/logic");
    const msgs = [
      { role: "user" as const, content: "hi" },
      {
        role: "assistant" as const,
        content: [
          { type: "thinking" as const, thinking: "x", signature: "s" },
          { type: "text" as const, text: "hello" },
        ],
      },
      { role: "assistant" as const, content: [{ type: "redacted_thinking" as const, data: "d" }] },
    ];
    stripThinking(msgs);
    expect(msgs[1].content).toEqual([{ type: "text", text: "hello" }]);
    expect(msgs[2].content).toEqual([{ type: "text", text: "(no reply)" }]);
  });
});
