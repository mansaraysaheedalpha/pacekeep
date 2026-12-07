import { describe, expect, it, vi } from "vitest";
import { categoryInfo, STRATEGY_CATEGORIES } from "@/lib/company-facts";
import { formatCompanyKnowledge } from "@/lib/company-knowledge/logic";
import { companyKnowledgeSources, listKnowledgeEntries } from "@/lib/company-knowledge/service";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  companyFact: { findMany: vi.fn().mockResolvedValue([]) },
  workspaceBranding: { findUnique: vi.fn().mockResolvedValue(null) },
  servicePackage: { findMany: vi.fn().mockResolvedValue([]) },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

describe("Company Knowledge", () => {
  it("reuses existing customer facts in Marketing Audiences", () => {
    expect(STRATEGY_CATEGORIES).toContain("customers");
    expect(categoryInfo("customers").label).toBe("Audiences");
    expect(categoryInfo("marketing_plan").label).toBe("Marketing plan");
  });

  it("includes individual references for entries, branding and packages", () => {
    const block = formatCompanyKnowledge(
      [{ id: "plan-a", category: "marketing_plan", title: "Launch plan", body: "Review enquiries monthly.", reviewBy: "2026-12-01" }],
      {
        brand: { legalName: "Test Business", tagline: null, website: null },
        packages: [{ id: "package-a", name: "Starter", description: "Initial setup" }],
      },
      new Date("2026-12-07"),
    );
    expect(block).toContain("## Marketing plan\n### Launch plan [NEEDS REVIEW]");
    expect(block).toContain("/settings/company-facts#fact-plan-a");
    expect(block).toContain("/settings/company-facts#brand");
    expect(block).toContain("/settings/company-facts#package-package-a");
    expect(block).toContain("Keep internal references out of external-facing drafts");
  });

  it("scopes strategies and source data to the requested workspace", async () => {
    await listKnowledgeEntries("workspace-a", STRATEGY_CATEGORIES);
    await companyKnowledgeSources("workspace-a");
    expect(db.companyFact.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { workspaceId: "workspace-a", category: { in: ["marketing_plan", "customers"] } },
    }));
    expect(db.workspaceBranding.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { workspaceId: "workspace-a" },
    }));
    expect(db.servicePackage.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { workspaceId: "workspace-a", archivedAt: null },
    }));
  });
});
