import { describe, expect, it } from "vitest";
import { splitAssistantCitations } from "@/lib/assistant/citations";

describe("assistant knowledge citations", () => {
  it("turns strategy and knowledge references into links and keeps surrounding text", () => {
    expect(splitAssistantCitations("See [Launch plan](/marketing/strategy/plan-a) and [Customer note](/settings/company-facts#fact-a)."))
      .toEqual([
        { text: "See " }, { text: "Launch plan", href: "/marketing/strategy/plan-a" },
        { text: " and " }, { text: "Customer note", href: "/settings/company-facts#fact-a" }, { text: "." },
      ]);
    expect(splitAssistantCitations("[Retail](/marketing/strategy#audience-a)")).toEqual([
      { text: "Retail", href: "/marketing/strategy#audience-a" },
    ]);
  });

  it.each(["//example.org", "https://example.org", "javascript:alert(1)", "/marketing/strategy/../settings"])(
    "keeps unsupported destinations as plain text (%s)",
    (href) => {
      const text = `[Link](${href})`;
      expect(splitAssistantCitations(text)).toEqual([{ text }]);
    },
  );
});
