import { beforeEach, describe, expect, it, vi } from "vitest";
import { marketingPlanView, runStrategyCommand, strategyRecords } from "@/lib/marketing/strategy-service";
import { saveCampaign } from "@/lib/marketing/service";
import { campaignSchema } from "@/lib/marketing/schemas";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  workspace: { findUniqueOrThrow: vi.fn() },
  workspaceMember: { findUnique: vi.fn() },
  target: { count: vi.fn() },
  marketingPlan: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  marketingPlanProject: { deleteMany: vi.fn(), createMany: vi.fn() },
  audience: { create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(), count: vi.fn(), findMany: vi.fn() },
  campaign: { updateMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  campaignAudience: { deleteMany: vi.fn(), createMany: vi.fn() },
  lead: { findMany: vi.fn() },
  touchpoint: { groupBy: vi.fn() },
  payment: { findMany: vi.fn() },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

const workspaceId = "workspace-a";
const admin = { userId: "admin", workspaceId, role: "admin" as const };
const member = { userId: "member", workspaceId, role: "member" as const };
const planInput = {
  kind: "savePlan", id: "", name: "Plan", periodStart: "2026-12-01", periodEnd: "2026-12-31", status: "active",
  objectives: "Improve enquiries", positioning: "Reliable partner", channels: ["email"], budgetAmount: "25",
  budgetCurrency: "", ownerId: "admin", projectIds: ["project-a", "project-b"],
};
const campaignInput = campaignSchema.parse({
  id: "campaign-a", name: "Campaign", status: "active", objective: "Enquiries", ownerId: "admin",
  budgetAmount: null, marketingPlanId: "plan-a", audienceIds: ["audience-a", "audience-b"],
});

describe("marketing strategy records", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation((work) => Array.isArray(work) ? Promise.all(work) : work(db));
    db.workspaceMember.findUnique.mockResolvedValue({ userId: "admin", user: { name: "Admin" } });
  });

  it("restricts plan and audience writes to admins", async () => {
    for (const raw of [planInput, { kind: "archiveAudience", id: "audience-a", confirmed: "yes" }, { kind: "deletePlan", id: "plan-a", confirmed: "yes" }]) {
      expect(await runStrategyCommand(member, raw)).toMatchObject({ ok: false });
    }
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.audience.updateMany).not.toHaveBeenCalled();
    expect(db.marketingPlan.deleteMany).not.toHaveBeenCalled();
  });

  it("scopes active records and refuses foreign strategy mutations", async () => {
    await strategyRecords(workspaceId, true);
    expect(db.marketingPlan.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId, status: "active" } }));
    expect(db.audience.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId, archivedAt: null } }));
    db.marketingPlan.updateMany.mockResolvedValue({ count: 0 });
    db.audience.deleteMany.mockResolvedValue({ count: 0 });
    expect(await runStrategyCommand(admin, { kind: "archivePlan", id: "foreign", confirmed: "yes" })).toMatchObject({ ok: false });
    expect(await runStrategyCommand(admin, { kind: "deleteAudience", id: "foreign", confirmed: "yes" })).toMatchObject({ ok: false });
    expect(db.marketingPlan.updateMany).toHaveBeenCalledWith({ where: { workspaceId, id: "foreign" }, data: { status: "archived" } });
    expect(db.audience.deleteMany).toHaveBeenCalledWith({ where: { workspaceId, id: "foreign" } });
  });

  it("links plans only to local projects and uses the workspace budget currency", async () => {
    db.target.count.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    db.workspace.findUniqueOrThrow.mockResolvedValue({ defaultCurrency: "SLE" });
    expect(await runStrategyCommand(admin, planInput)).toMatchObject({ ok: false });
    expect(db.marketingPlan.create).not.toHaveBeenCalled();
    expect(await runStrategyCommand(admin, planInput)).toMatchObject({ ok: true });
    expect(db.target.count).toHaveBeenCalledWith({ where: { workspaceId, id: { in: ["project-a", "project-b"] } } });
    expect(db.marketingPlan.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        workspaceId, ownerId: "admin", createdBy: "admin", budgetAmount: 25, budgetCurrency: "SLE",
        projects: { create: [{ targetId: "project-a" }, { targetId: "project-b" }] },
      }),
    });
  });

  it("validates the plan and every audience in the campaign workspace before linking", async () => {
    db.marketingPlan.findFirst.mockResolvedValueOnce(null).mockResolvedValue({ id: "plan-a" });
    db.audience.count.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    db.campaign.updateMany.mockResolvedValue({ count: 1 });
    expect(await saveCampaign(admin, campaignInput)).toMatchObject({ ok: false });
    expect(await saveCampaign(admin, campaignInput)).toMatchObject({ ok: false });
    expect(db.campaign.updateMany).not.toHaveBeenCalled();
    expect(await saveCampaign(admin, campaignInput)).toMatchObject({ ok: true });
    expect(db.marketingPlan.findFirst).toHaveBeenCalledWith({ where: { workspaceId, id: "plan-a" }, select: { id: true } });
    expect(db.audience.count).toHaveBeenCalledWith({ where: { workspaceId, id: { in: ["audience-a", "audience-b"] } } });
    expect(db.campaign.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "campaign-a", workspaceId }, data: expect.objectContaining({ marketingPlanId: "plan-a" }),
    }));
    expect(db.campaignAudience.createMany).toHaveBeenCalledWith({
      data: ["audience-a", "audience-b"].map((audienceId) => ({ campaignId: "campaign-a", audienceId })),
    });
  });

  it("archives plans and audiences without modifying their campaigns", async () => {
    db.marketingPlan.updateMany.mockResolvedValue({ count: 1 });
    db.audience.updateMany.mockResolvedValue({ count: 1 });
    expect(await runStrategyCommand(admin, { kind: "archivePlan", id: "plan-a", confirmed: "yes" })).toMatchObject({ ok: true });
    expect(await runStrategyCommand(admin, { kind: "archiveAudience", id: "audience-a", confirmed: "yes" })).toMatchObject({ ok: true });
    expect(db.campaign.updateMany).not.toHaveBeenCalled();
    expect(db.campaign.deleteMany).not.toHaveBeenCalled();
    expect(db.campaignAudience.deleteMany).not.toHaveBeenCalled();
  });

  it("uses the funnel for linked campaigns and never mixes currencies", async () => {
    const date = new Date("2026-12-01");
    db.marketingPlan.findFirst.mockResolvedValue({ ownerId: "admin", campaigns: [{ id: "one" }, { id: "two" }] });
    db.lead.findMany.mockResolvedValue([{ attributedCampaignId: "one", stage: "won", createdAt: date, closedAt: date, attributionLockedAt: date }]);
    db.touchpoint.groupBy.mockResolvedValue([{ campaignId: "one", _count: { _all: 2 } }, { campaignId: "two", _count: { _all: 3 } }]);
    db.payment.findMany.mockResolvedValue([
      { lead: { attributedCampaignId: "one" }, amount: 20, currency: "USD", receivedOn: date },
      { lead: { attributedCampaignId: "two" }, amount: 30, currency: "SLE", receivedOn: date },
      { lead: { attributedCampaignId: "two" }, amount: 10, currency: "USD", receivedOn: date },
    ]);
    const view = await marketingPlanView(workspaceId, "plan-a");
    expect(db.marketingPlan.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId, id: "plan-a" } }));
    expect(db.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ workspaceId, lead: { workspaceId, attributedCampaignId: { in: ["one", "two"] } } }),
    }));
    expect(view?.results.totals).toMatchObject({
      enquiries: 5, qualified: 1, won: 1,
      cash: expect.arrayContaining([{ currency: "USD", total: 30 }, { currency: "SLE", total: 30 }]),
    });
    expect(view?.results.totals.cash).toHaveLength(2);
  });
});
