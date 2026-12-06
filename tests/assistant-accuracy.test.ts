import { describe, expect, it } from "vitest";

import { ACCURACY_RULES, failedToolResult, VERIFY_HINT, VERIFY_TOOLS, withVerifyHint } from "@/lib/assistant/accuracy";

describe("assistant accuracy rules", () => {
  it("tells the assistant to check packages and other data before saying they don't exist", () => {
    expect(ACCURACY_RULES).toContain("list_service_packages");
    expect(ACCURACY_RULES).toContain("list_company_facts");
    expect(ACCURACY_RULES).toContain("list_invoices");
    expect(ACCURACY_RULES).toMatch(/doesn't exist/);
    expect(ACCURACY_RULES).toMatch(/name the record/);
    expect(ACCURACY_RULES).toMatch(/couldn't verify/);
  });

  it("adds the check-first hint to read tools only, once", () => {
    const t = withVerifyHint({ name: "list_service_packages", description: "Packages." });
    expect(t.description).toBe(`Packages.${VERIFY_HINT}`);
    expect(withVerifyHint(t).description).toBe(t.description);
    expect(withVerifyHint({ name: "save_service_package", description: "Save." }).description).toBe("Save.");
    expect(VERIFY_TOOLS).toContain("list_service_packages");
  });

  it("failed tools say they couldn't verify", () => {
    const r = failedToolResult("boom");
    expect(r.error).toBe("boom");
    expect(r.verified).toBe(false);
    expect(r.note).toMatch(/couldn't verify/);
  });
});
