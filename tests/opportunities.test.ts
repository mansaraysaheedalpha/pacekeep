import { describe, expect, it } from "vitest";

import {
  answeredCount,
  canMoveOpportunity,
  cleanAnswers,
  collectSeenUrls,
  crmSummary,
  crmSummaryText,
  experimentDatesError,
  experimentTally,
  nextStatuses,
  normUrl,
  parseReport,
} from "@/lib/opportunities/logic";

describe("opportunity status", () => {
  it("allows one step forward/back and dropping", () => {
    expect(canMoveOpportunity("idea", "investigating")).toBe(true);
    expect(canMoveOpportunity("investigating", "validated")).toBe(true);
    expect(canMoveOpportunity("validated", "offering")).toBe(true);
    expect(canMoveOpportunity("offering", "dropped")).toBe(true);
    expect(canMoveOpportunity("dropped", "idea")).toBe(true);
    expect(canMoveOpportunity("idea", "idea")).toBe(true);
  });
  it("blocks skipping steps", () => {
    expect(canMoveOpportunity("idea", "offering")).toBe(false);
    expect(canMoveOpportunity("idea", "validated")).toBe(false);
    expect(canMoveOpportunity("dropped", "offering")).toBe(false);
    expect(canMoveOpportunity("nonsense", "idea")).toBe(false);
    expect(nextStatuses("offering")).toEqual(["validated", "dropped"]);
  });
});

describe("answers", () => {
  it("keeps known non-empty answers only", () => {
    const a = cleanAnswers({ problem: " yes ", howMany: "", junk: "x", cost: 5 });
    expect(a).toEqual({ problem: "yes" });
    expect(answeredCount(a)).toBe(1);
    expect(cleanAnswers(null)).toEqual({});
  });
});

const item = (over: Record<string, unknown> = {}) => ({
  title: "Website care plans for hotels",
  kind: "recurring",
  problem: "Hotel sites are out of date",
  evidence: ["https://example.com/hotels"],
  who_has_it: "Small hotels",
  how_to_serve: "Monthly care plan",
  pricing_model: "Monthly fee",
  ...over,
});

describe("parseReport", () => {
  it("parses valid items", () => {
    const r = parseReport({ opportunities: [item()], note: " hi " });
    expect(r.opportunities).toHaveLength(1);
    expect(r.opportunities[0].whoHasIt).toBe("Small hotels");
    expect(r.note).toBe("hi");
  });
  it("drops items with no real URL evidence", () => {
    const r = parseReport({ opportunities: [item({ evidence: [] }), item({ evidence: ["not a url", "ftp://x.com"] }), item({ kind: "bogus" })] });
    expect(r.opportunities).toHaveLength(0);
    expect(r.dropped).toBe(3);
  });
  it("keeps only URLs the search actually returned", () => {
    const seen = new Set([normUrl("https://www.example.com/hotels/")]);
    const r = parseReport({ opportunities: [item({ evidence: ["https://example.com/hotels", "https://made-up.com/x"] }), item({ evidence: ["https://made-up.com/y"] })] }, seen);
    expect(r.opportunities).toHaveLength(1);
    expect(r.opportunities[0].evidence).toEqual(["https://example.com/hotels"]);
    expect(r.dropped).toBe(1);
  });
  it("caps at 6 and rejects bad shape", () => {
    const r = parseReport({ opportunities: Array.from({ length: 9 }, () => item()) });
    expect(r.opportunities).toHaveLength(6);
    expect(parseReport("nope").opportunities).toEqual([]);
  });
});

describe("collectSeenUrls", () => {
  it("collects URLs from tool results and citations, not model-written tool input", () => {
    const msgs = [
      { role: "assistant", content: [
        { type: "server_tool_use", input: { url: "https://typed-by-model.com" } },
        { type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://a.com/p", title: "A" }] },
        { type: "text", text: "x", citations: [{ type: "web_search_result_location", url: "https://b.com" }] },
      ] },
    ];
    const s = collectSeenUrls(msgs);
    expect(s.has(normUrl("https://a.com/p"))).toBe(true);
    expect(s.has(normUrl("https://b.com"))).toBe(true);
    expect(s.has(normUrl("https://typed-by-model.com"))).toBe(false);
  });
});

describe("crmSummary", () => {
  it("aggregates won industries and lost reasons", () => {
    const s = crmSummary([
      { stage: "won", industry: "Hotel", lostReason: null },
      { stage: "won", industry: "hotel ", lostReason: null },
      { stage: "won", industry: null, lostReason: null },
      { stage: "lost", industry: "School", lostReason: "Price" },
      { stage: "prospect", industry: "Bank", lostReason: null },
    ]);
    expect(s.total).toBe(5);
    expect(s.wonByIndustry[0]).toEqual(["hotel", 2]);
    expect(s.lostReasons).toEqual([["price", 1]]);
    expect(crmSummaryText(s)).toContain("hotel (2)");
  });
});

describe("experiments", () => {
  it("tallies stages and win rate", () => {
    expect(experimentTally(["won", "lost", "lost", "meeting", "won"])).toEqual({ total: 5, won: 2, lost: 2, open: 1, winRate: 50 });
    expect(experimentTally(["prospect"]).winRate).toBeNull();
    expect(experimentTally([]).total).toBe(0);
  });
  it("checks dates", () => {
    expect(experimentDatesError("2026-01-05", "2026-01-01")).toMatch(/before/);
    expect(experimentDatesError("2026-1-5", null)).toMatch(/not valid/);
    expect(experimentDatesError("2026-01-01", "2026-01-01")).toBeNull();
    expect(experimentDatesError(null, null)).toBeNull();
  });
});
