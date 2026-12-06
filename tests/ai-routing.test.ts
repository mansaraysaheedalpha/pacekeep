import { describe, expect, it } from "vitest";

import { isPurpose, MODELS, modelParams, parseRouterReply, routerInput, tierForPurpose } from "@/lib/ai/models";

describe("model tiers", () => {
  it("maps tiers to the agreed models and effort", () => {
    expect(modelParams("deep")).toEqual({ model: "claude-opus-5-5", output_config: { effort: "medium" } });
    expect(modelParams("action")).toEqual({ model: "claude-sonnet-5-5", output_config: { effort: "low" } });
    expect(MODELS.router.model).toBe("claude-haiku-5-5");
  });

  it("buttons with a known purpose skip the router", () => {
    expect(tierForPurpose("research_brief")).toBe("deep");
    expect(tierForPurpose("analyst")).toBe("deep");
    expect(tierForPurpose("strategy")).toBe("deep");
    expect(tierForPurpose("draft_message")).toBe("action");
  });

  it("only accepts known purposes", () => {
    expect(isPurpose("research_brief")).toBe(true);
    expect(isPurpose("deep")).toBe(false);
    expect(isPurpose(undefined)).toBe(false);
    expect(isPurpose(42)).toBe(false);
  });
});

describe("router reply", () => {
  it("reads deep", () => {
    expect(parseRouterReply("deep")).toBe("deep");
    expect(parseRouterReply(" Deep.")).toBe("deep");
    expect(parseRouterReply('"deep"')).toBe("deep");
  });
  it("defaults to action for anything else", () => {
    expect(parseRouterReply("action")).toBe("action");
    expect(parseRouterReply("")).toBe("action");
    expect(parseRouterReply("I think this is deeper work")).toBe("action");
    expect(parseRouterReply("not deep")).toBe("action");
  });
  it("caps long input", () => {
    expect(routerInput("x".repeat(5000)).length).toBeLessThanOrEqual(2001);
    expect(routerInput("hi")).toBe("hi");
  });
});
