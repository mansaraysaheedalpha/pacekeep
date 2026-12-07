import { describe, expect, it, vi } from "vitest";
import { categoryInfo, FACT_CATEGORY_KEYS } from "@/lib/company-facts";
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
  it("keeps existing customer facts and removes the plan text category", () => {
    expect(categoryInfo("customers").label).toBe("Who we sell to");
    expect(FACT_CATEGORY_KEYS).not.toContain("marketing_plan");
  });

  it("includes individual references for entries, branding and packages", () => {
    const block = formatCompanyKnowledge(
      [{ id: "fact-a", category: "customers", title: "Customer note", body: "Ask about enquiry volume.", reviewBy: "2026-12-01" }],
      {
        brand: { legalName: "Test Business", tagline: null, website: null },
        packages: [{ id: "package-a", name: "Starter", description: "Initial setup" }],
        plans: [{
          id: "plan-a", name: "Launch plan", objectives: "Review enquiries monthly.", positioning: "", channels: ["website"],
          periodStart: new Date("2026-12-01"), periodEnd: new Date("2026-12-31"),
          budgetAmount: 5000, budgetCurrency: "USD", projects: [{ target: { title: "Launch website" } }],
        }],
        audiences: [{ id: "audience-a", name: "Retail shops", industries: ["Retail"], businessSize: "", locations: [], decisionMaker: "", needs: "", notes: "" }],
      },
      new Date("2026-12-07"),
    );
    expect(block).toContain("## Who we sell to\n### Customer note [NEEDS REVIEW]");
    expect(block).toContain("## Active marketing plans\n### Launch plan");
    expect(block).toContain("/marketing/strategy/plan-a");
    expect(block).toContain("Plan period: 2026-12-01 to 2026-12-31");
    expect(block).toContain("Budget: USD 5,000");
    expect(block).toContain("Linked projects: Launch website");
    expect(block).toContain("## Active audiences\n### Retail shops");
    expect(block).toContain("/marketing/strategy#audience-audience-a");
    expect(block).toContain("/settings/company-facts#fact-fact-a");
    expect(block).toContain("/settings/company-facts#brand");
    expect(block).toContain("/settings/company-facts#package-package-a");
    expect(block).toContain("Keep internal references out of external-facing drafts");
  });

  it("scopes strategies and source data to the requested workspace", async () => {
    await listKnowledgeEntries("workspace-a");
    await companyKnowledgeSources("workspace-a");
    expect(db.companyFact.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { workspaceId: "workspace-a" },
    }));
    expect(db.workspaceBranding.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { workspaceId: "workspace-a" },
    }));
    expect(db.servicePackage.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { workspaceId: "workspace-a", archivedAt: null },
    }));
  });
});
