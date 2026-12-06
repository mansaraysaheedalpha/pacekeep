import { describe, expect, it } from "vitest";

import { activeTopics, curriculum, isKnownTopic, nextTopic, progress } from "@/lib/guide/logic";
import { TOPICS, type GuideTopic } from "@/lib/guide/topics";
import { KNOWLEDGE } from "@/lib/guide/knowledge";

const t = (id: string, prerequisites: string[] = [], placeholder = false): GuideTopic => ({
  id,
  title: id,
  tool: "start",
  summary: "",
  prerequisites,
  placeholder,
});

describe("manifest", () => {
  it("has unique ids, known prerequisites and text for every topic", () => {
    const ids = TOPICS.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const x of TOPICS) {
      for (const p of x.prerequisites) expect(ids).toContain(p);
      expect(KNOWLEDGE[x.id]?.length ?? 0).toBeGreaterThan(50);
    }
  });
  it("starts with the welcome topic", () => {
    expect(curriculum(TOPICS)[0].id).toBe("welcome");
  });
});

describe("curriculum", () => {
  it("puts prerequisites first and hides placeholders", () => {
    const order = curriculum([t("b", ["a"]), t("a"), t("c", ["b"]), t("x", [], true)]).map((x) => x.id);
    expect(order).toEqual(["a", "b", "c"]);
  });
  it("survives cycles and unknown prerequisites", () => {
    const order = curriculum([t("a", ["b"]), t("b", ["a"]), t("c", ["zzz"])]).map((x) => x.id);
    expect(order.sort()).toEqual(["a", "b", "c"]);
  });
});

describe("nextTopic", () => {
  const list = [t("a"), t("b", ["a"]), t("c", ["a"]), t("d", ["b", "c"])];
  it("suggests the first ready topic", () => {
    expect(nextTopic(list, [])?.id).toBe("a");
    expect(nextTopic(list, ["a"])?.id).toBe("b");
    expect(nextTopic(list, ["a", "b"])?.id).toBe("c");
  });
  it("falls back when nothing is ready, and ends with null", () => {
    expect(nextTopic(list, ["b", "c"])?.id).toBe("a");
    expect(nextTopic(list, ["a", "b", "c", "d"])).toBeNull();
  });
  it("ignores placeholder prerequisites", () => {
    expect(nextTopic([t("p", [], true), t("q", ["p"])], [])?.id).toBe("q");
  });
});

describe("progress", () => {
  it("counts active topics only", () => {
    const list = [t("a"), t("b"), t("c"), t("p", [], true)];
    expect(progress(list, ["a", "p", "zzz"])).toEqual({ done: 1, total: 3, percent: 33 });
    expect(progress([], [])).toEqual({ done: 0, total: 0, percent: 0 });
  });
  it("knows topics", () => {
    expect(isKnownTopic(TOPICS, "pipeline")).toBe(true);
    expect(isKnownTopic(TOPICS, "invoices-clients")).toBe(true);
    expect(isKnownTopic(TOPICS, "nope")).toBe(false);
    expect(activeTopics(TOPICS).length).toBe(TOPICS.length);
  });
});
