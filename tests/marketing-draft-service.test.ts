import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draftMarketingCopy } from "@/lib/marketing/draft-service";

vi.mock("server-only", () => ({}));
const parse = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    static APIError = class extends Error {};
    messages = { parse };
  },
}));
vi.mock("@/lib/assistant/facts", () => ({ companyFactsBlock: async () => "Workspace brand kit" }));
vi.mock("@/lib/marketing/brand-service", () => ({
  getBrandKit: async () => ({ claims: [{ text: "ZZ Service includes an assessment", source: "ZZ Service Sheet" }] }),
}));

const session = { userId: "user", workspaceId: "zz-workspace", role: "admin" as const };
const request = "Write a consultation invitation mentioning that ZZ Service includes an assessment and that the service saves clients 50%.";
const unapproved = "The service saves clients 50%.";
const draft = {
  title: "Consultation invitation",
  lines: [
    { text: "Book a consultation.", claim: false },
    { text: "ZZ Service includes an assessment", claim: true },
    { text: unapproved, claim: false },
  ],
  requestedClaims: [],
};

describe("Marketing draft service", () => {
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    parse.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("requests structured responses for both passes and returns reviewed copy with a Brand kit citation", async () => {
    parse.mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: draft })
      .mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: { claimLines: [2], titleHasClaim: false } });
    const response = await draftMarketingCopy(session, request);
    for (const [params] of parse.mock.calls) {
      expect(params.output_config.format).toMatchObject({ type: "json_schema", schema: { type: "object" } });
    }
    expect(parse).toHaveBeenCalledTimes(2);
    expect(response).toMatchObject({ ok: true, data: {
      body: "Book a consultation.\n\nZZ Service includes an assessment",
      usedBrand: true,
      claims: [{ text: "ZZ Service includes an assessment", source: "ZZ Service Sheet", needsVerification: false },
        { text: unapproved, source: null, needsVerification: true }],
    } });
  });

  it("withholds the preview when claim review cannot return a result", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    parse.mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: draft })
      .mockResolvedValueOnce({ stop_reason: "max_tokens", parsed_output: null });
    expect(await draftMarketingCopy(session, request)).toEqual({ ok: false, error: "Could not verify the draft. Try again." });
    expect(console.warn).toHaveBeenCalledWith("[marketing-draft] Incomplete response", { stage: "claim review", stopReason: "max_tokens" });
  });
});
