import { describe, expect, it } from "vitest";

import {
  clampScore,
  coachNote,
  extractJson,
  parseCoach,
  parseQualification,
  recommendationFor,
  resolveRecommendation,
  sortByFit,
  storedReasons,
  validFollowUp,
} from "@/lib/coach/logic";

describe("clampScore", () => {
  it("rounds and clamps", () => {
    expect(clampScore(72.6)).toBe(73);
    expect(clampScore(140)).toBe(100);
    expect(clampScore(-5)).toBe(0);
    expect(clampScore("55")).toBe(55);
  });
  it("rejects junk", () => {
    expect(clampScore("high")).toBeNull();
    expect(clampScore(NaN)).toBeNull();
    expect(clampScore(null)).toBeNull();
  });
});

describe("recommendation", () => {
  it("maps bands", () => {
    expect(recommendationFor(70)).toBe("approach_now");
    expect(recommendationFor(69)).toBe("nurture");
    expect(recommendationFor(40)).toBe("nurture");
    expect(recommendationFor(39)).toBe("not_a_fit");
  });
  it("accepts a neighbouring band, not a far one", () => {
    expect(resolveRecommendation(75, "nurture")).toBe("nurture");
    expect(resolveRecommendation(75, "not a fit")).toBe("approach_now");
    expect(resolveRecommendation(20, "Approach-Now")).toBe("not_a_fit");
    expect(resolveRecommendation(50, "whatever")).toBe("nurture");
  });
});

describe("extractJson", () => {
  it("reads fenced and embedded JSON", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here: {"a":"x}y","b":{"c":2}} done')).toEqual({ a: "x}y", b: { c: 2 } });
  });
  it("returns null when absent or broken", () => {
    expect(extractJson("no json")).toBeNull();
    expect(extractJson("{bad json}")).toBeNull();
  });
});

describe("parseQualification", () => {
  it("cleans reasons and caps at 5", () => {
    const q = parseQualification({ score: 101, recommendation: "approach_now", reasons: ["- a", "b", " ", 3, "c", "d", "e", "f"] });
    expect(q).toEqual({ score: 100, recommendation: "approach_now", reasons: ["a", "b", "c", "d", "e"] });
  });
  it("rejects missing score or reasons", () => {
    expect(parseQualification({ score: "x", reasons: ["a"] })).toBeNull();
    expect(parseQualification({ score: 50, reasons: [] })).toBeNull();
    expect(parseQualification(null)).toBeNull();
  });
  it("storedReasons tolerates bad data", () => {
    expect(storedReasons(["a", 1, "b"])).toEqual(["a", "b"]);
    expect(storedReasons({})).toEqual([]);
  });
});

describe("validFollowUp", () => {
  it("keeps today to a year ahead", () => {
    expect(validFollowUp("2026-12-06", "2026-12-06")).toBe("2026-12-06");
    expect(validFollowUp("2026-12-10", "2026-12-06")).toBe("2026-12-10");
  });
  it("drops past, far, and invalid dates", () => {
    expect(validFollowUp("2026-12-05", "2026-12-06")).toBeNull();
    expect(validFollowUp("2028-01-01", "2026-12-06")).toBeNull();
    expect(validFollowUp("2026-02-30", "2026-01-01")).toBeNull();
    expect(validFollowUp("next week", "2026-12-06")).toBeNull();
  });
});

describe("parseCoach", () => {
  const base = {
    meaning: "They think Facebook is enough.",
    response: "Ask how many bookings come from it.",
    method: "SPIN selling",
    method_why: "They don't feel the pain yet.",
    next_step: "Call Friday",
    follow_up_on: "2026-12-12",
    whatsapp: "  Hi Aminata  ",
  };
  it("normalises method, date and draft", () => {
    const a = parseCoach(base, "2026-12-06")!;
    expect(a.method).toBe("spin");
    expect(a.followUpOn).toBe("2026-12-12");
    expect(a.whatsapp).toBe("Hi Aminata");
    expect(parseCoach({ ...base, method: "Value based", whatsapp: "" }, "2026-12-06")).toMatchObject({ method: "value_based", whatsapp: null });
    expect(parseCoach({ ...base, method: "magic", follow_up_on: "2020-01-01" }, "2026-12-06")).toMatchObject({ method: "consultative", followUpOn: null });
  });
  it("rejects missing fields", () => {
    expect(parseCoach({ ...base, response: "" }, "2026-12-06")).toBeNull();
  });
  it("builds a note", () => {
    const note = coachNote(parseCoach(base, "2026-12-06")!, "They have a Facebook page");
    expect(note).toContain("Situation: They have a Facebook page");
    expect(note).toContain("SPIN selling");
  });
});

describe("sortByFit", () => {
  it("puts high scores first, unscored last, stable", () => {
    const rows = [
      { id: "a", qualification: null },
      { id: "b", qualification: { score: 40 } },
      { id: "c", qualification: { score: 90 } },
      { id: "d", qualification: null },
    ];
    expect(sortByFit(rows).map((r) => r.id)).toEqual(["c", "b", "a", "d"]);
  });
});
