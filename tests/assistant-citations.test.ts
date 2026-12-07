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

  it("links the bare plan path in the observed QA reply and preserves punctuation", () => {
    const path = "/marketing/strategy/cmxdd7b4h000jjp07u16em4wd";
    const prefix = "From the **ZZ Citation Plan** (Active marketing plans, Reference: ";
    const suffix = "):\n\n- **Dates:** 1 Dec 2026 to 31 Dec 2026\n- **Budget:** USD 5,000\n- **Linked projects:** None linked";
    expect(splitAssistantCitations(prefix + path + suffix)).toEqual([
      { text: prefix }, { text: path, href: path }, { text: suffix },
    ]);
    expect(splitAssistantCitations("/settings/company-facts#brand.")).toEqual([
      { text: "/settings/company-facts#brand", href: "/settings/company-facts#brand" }, { text: "." },
    ]);
  });

  it.each([
    "https://example.org/marketing/strategy/plan-a",
    "//example.org/marketing/strategy/plan-a",
    "/marketing/strategy/plan-a/extra",
    "/marketing/strategy/plan-a?next=https://example.org",
  ])("leaves unrelated bare URLs as text (%s)", (href) => {
    const text = `Reference: ${href}`;
    expect(splitAssistantCitations(text)).toEqual([{ text }]);
  });

  it.each(["//example.org", "https://example.org", "javascript:alert(1)", "/marketing/strategy/../settings"])(
    "keeps unsupported destinations as plain text (%s)",
    (href) => {
      const text = `[Link](${href})`;
      expect(splitAssistantCitations(text)).toEqual([{ text }]);
    },
  );
});
