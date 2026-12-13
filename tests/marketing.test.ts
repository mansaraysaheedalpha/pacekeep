import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { parseWebsiteLead } from "@/lib/inbound/logic";
import { receiveWebsiteLead } from "@/lib/inbound/service";
import { fullUrl, funnelWindow, resolveTouch, summarizeFunnel } from "@/lib/marketing/logic";
import {
  campaignReport, changeAttribution, createCampaignLink, deleteCampaign, deleteCampaignLink, getCampaign, lockQualifiedAttribution, saveCampaign,
} from "@/lib/marketing/service";
import { campaignLinkSchema, campaignSchema } from "@/lib/marketing/schemas";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  inboundKey: { update: vi.fn() },
  inboundLead: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  inboundSettings: { findUnique: vi.fn() },
  workspaceMember: { findMany: vi.fn(), findUnique: vi.fn() },
  lead: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  leadActivity: { create: vi.fn(), createMany: vi.fn() },
  campaign: { findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
  campaignLink: { findFirst: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  target: { findFirst: vi.fn() },
  touchpoint: { create: vi.fn(), groupBy: vi.fn() },
  payment: { findMany: vi.fn() },
  attributionChange: { create: vi.fn(), createMany: vi.fn() },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

const workspaceId = "workspace-a";
const admin = { workspaceId, role: "admin" as const, userId: "admin-a" };
const member = { workspaceId, role: "member" as const, userId: "owner-a" };
const code = "first123";
const link = {
  id: "link-a", code, workspaceId, campaignId: "campaign-a", channel: "linkedin",
  utmSource: "LinkedIn", utmMedium: "social", utmCampaign: "Web & search", utmContent: "Post #1",
};
const payload = { externalId: "enquiry-1", name: "Ada", email: "ada@example.org", message: "Please send details." };
const key = { workspaceId, id: "key-a" };
function enquiry(fields: object = {}) {
  const parsed = parseWebsiteLead({ ...payload, ...fields });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.data;
}

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((work) => Array.isArray(work) ? Promise.all(work) : work(db));
  db.inboundKey.update.mockResolvedValue({});
  db.inboundLead.create.mockResolvedValue({ id: "inbound-a" });
  db.workspaceMember.findMany.mockResolvedValue([]);
  db.lead.findMany.mockResolvedValue([]);
  db.lead.create.mockResolvedValue({ id: "lead-a" });
  db.touchpoint.create.mockResolvedValue({ id: "touch-a" });
});

describe("tracked links and evidence", () => {
  it("encodes UTMs and publishes only tracking parameters", () => {
    const result = fullUrl({ ...link, destinationUrl: "https://example.org/contact?email=private#section" });
    expect(result).toBe("https://example.org/contact?utm_source=LinkedIn&utm_medium=social&utm_campaign=Web+%26+search&utm_content=Post+%231&pk_c=first123");
  });

  it("verifies a matching code with the stored values", () => {
    expect(resolveTouch({ workspaceId, pkCode: code, utmSource: "untrusted" }, new Map([[code, link]])))
      .toMatchObject({ evidence: "verified", campaignId: "campaign-a", campaignLinkId: "link-a", utmSource: "LinkedIn" });
  });

  it("treats foreign codes and UTM-only enquiries as uncredited", () => {
    const foreign = { workspaceId: "workspace-b", pkCode: code };
    expect(resolveTouch(foreign, new Map([[code, link]]))).toBeNull();
    expect(resolveTouch({ ...foreign, utmSource: "linkedin", utmTerm: "tools" }, new Map([[code, link]])))
      .toMatchObject({ evidence: "utm_only", channel: "linkedin", campaignId: null, campaignLinkId: null, utmTerm: "tools" });
    expect(resolveTouch({ workspaceId }, new Map())).toBeNull();
  });
});

describe("website enquiries", () => {
  it("credits the first enquiry and only advances the latest touch for a duplicate lead", async () => {
    db.campaignLink.findFirst.mockResolvedValueOnce(link).mockResolvedValueOnce({
      ...link, id: "link-b", campaignId: "campaign-b", code: "second12",
    });
    db.touchpoint.create.mockResolvedValueOnce({ id: "touch-a" }).mockResolvedValueOnce({ id: "touch-b" });
    expect(await receiveWebsiteLead(key, enquiry({ pkCode: code, selfReportedSource: "A colleague" })))
      .toEqual({ status: 201, leadId: "lead-a" });
    expect(db.campaignLink.findFirst).toHaveBeenCalledWith({ where: { workspaceId, code, campaign: { workspaceId } } });
    expect(db.lead.update).toHaveBeenNthCalledWith(1, {
      where: { id: "lead-a", workspaceId },
      data: { firstTouchpointId: "touch-a", lastTouchpointId: "touch-a", attributedCampaignId: "campaign-a" },
    });
    expect(db.lead.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "lead-a", workspaceId, OR: [{ selfReportedSource: null }, { selfReportedSource: "" }] },
      data: { selfReportedSource: "A colleague" },
    }));

    db.lead.findMany.mockResolvedValueOnce([{ id: "lead-a", company: "Ada", email: payload.email, ownerId: null }]);
    expect(await receiveWebsiteLead(key, enquiry({ externalId: "enquiry-2", pkCode: "second12" })))
      .toEqual({ status: 201, leadId: "lead-a", duplicateOf: "lead-a" });
    expect(db.touchpoint.create).toHaveBeenNthCalledWith(2, expect.objectContaining({
      data: expect.objectContaining({ campaignId: "campaign-b", kind: "website_enquiry" }),
    }));
    expect(db.lead.update).toHaveBeenNthCalledWith(2, {
      where: { id: "lead-a", workspaceId }, data: { lastTouchpointId: "touch-b" },
    });
  });

  it("accepts the legacy payload and records an Unknown touch only once across replays", async () => {
    expect(parseWebsiteLead(payload)).toMatchObject({ ok: true, data: { externalId: "enquiry-1" } });
    db.inboundLead.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ leadId: "lead-a", duplicate: false });
    expect(await receiveWebsiteLead(key, enquiry())).toEqual({ status: 201, leadId: "lead-a" });
    expect(await receiveWebsiteLead(key, enquiry())).toEqual({ status: 200, leadId: "lead-a" });
    expect(db.touchpoint.create).toHaveBeenCalledTimes(1);
    expect(db.touchpoint.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ workspaceId, inboundLeadId: "inbound-a", evidence: null }),
    }));
    expect(db.lead.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { firstTouchpointId: "touch-a", lastTouchpointId: "touch-a", attributedCampaignId: null },
    }));
  });

  it("answers a concurrent external ID collision as a replay", async () => {
    db.inboundLead.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ leadId: "lead-a", duplicate: false });
    db.inboundLead.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("duplicate", {
      code: "P2002", clientVersion: "test",
    }));
    expect(await receiveWebsiteLead(key, enquiry())).toEqual({ status: 200, leadId: "lead-a" });
    expect(db.touchpoint.create).not.toHaveBeenCalled();
  });
});

describe("campaign permissions and attribution", () => {
  it("lets admins clear credit and audit every affected lead before deleting a campaign", async () => {
    expect(await deleteCampaign(member, "campaign-a")).toMatchObject({ ok: false });
    expect(db.$transaction).not.toHaveBeenCalled();
    db.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "campaign-a", name: "Campaign A" }]);
    expect(await deleteCampaign(admin, "foreign")).toMatchObject({ ok: false });
    expect(db.campaign.delete).not.toHaveBeenCalled();

    db.lead.findMany.mockResolvedValue([{ id: "lead-a" }, { id: "lead-b" }]);
    expect(await deleteCampaign(admin, "campaign-a")).toEqual({ ok: true, data: null });
    expect(db.$queryRaw).toHaveBeenLastCalledWith(expect.anything(), "campaign-a", workspaceId);
    const where = { workspaceId, attributedCampaignId: "campaign-a" };
    expect(db.lead.findMany).toHaveBeenCalledWith({ where, select: { id: true } });
    expect(db.lead.updateMany).toHaveBeenCalledWith({ where, data: { attributedCampaignId: null, attributionNote: "Campaign deleted" } });
    expect(db.attributionChange.createMany).toHaveBeenCalledWith({
      data: ["lead-a", "lead-b"].map((leadId) => ({
        workspaceId, leadId, fromCampaignId: "campaign-a", fromCampaignName: "Campaign A",
        toCampaignId: null, changedBy: admin.userId, reason: "Campaign deleted",
      })),
    });
    expect(db.campaign.delete).toHaveBeenCalledWith({ where: { id: "campaign-a", workspaceId } });
  });

  it("restricts link deletion to admins and checks both the workspace and parent campaign", async () => {
    expect(await deleteCampaignLink(member, "campaign-a", "link-a")).toMatchObject({ ok: false });
    expect(db.campaignLink.deleteMany).not.toHaveBeenCalled();
    db.campaignLink.deleteMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    expect(await deleteCampaignLink(admin, "foreign", "link-a")).toMatchObject({ ok: false });
    expect(await deleteCampaignLink(admin, "campaign-a", "link-a")).toMatchObject({ ok: true });
    expect(db.campaignLink.deleteMany).toHaveBeenLastCalledWith({
      where: { id: "link-a", campaignId: "campaign-a", workspaceId },
    });
    expect(db.lead.updateMany).not.toHaveBeenCalled();
  });

  it("scopes campaign reads and writes, and restricts edits to admins", async () => {
    db.campaign.findFirst.mockResolvedValue(null);
    db.workspaceMember.findUnique.mockResolvedValue({ userId: member.userId });
    db.campaign.updateMany.mockResolvedValue({ count: 0 });
    expect(await getCampaign(workspaceId, "foreign")).toBeNull();
    expect(db.campaign.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId, id: "foreign" } }));
    const data = campaignSchema.parse({
      id: "foreign", name: "Campaign", status: "draft", objective: "Website leads", ownerId: member.userId, budgetAmount: null,
    });
    expect(await saveCampaign(member, data)).toMatchObject({ ok: false });
    expect(db.campaign.updateMany).not.toHaveBeenCalled();
    expect(await saveCampaign(admin, data)).toMatchObject({ ok: false });
    expect(db.campaign.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId, id: "foreign" } }));
    expect(await saveCampaign(admin, { ...data, targetId: "foreign-target" })).toMatchObject({ ok: false });
    expect(db.target.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId, id: "foreign-target" } }));
  });

  it("only lets a member create links for their own campaign in the workspace", async () => {
    const data = campaignLinkSchema.parse({
      campaignId: link.campaignId, label: "Post", channel: link.channel, destinationUrl: "https://example.org",
      utmSource: link.utmSource, utmMedium: link.utmMedium, utmCampaign: link.utmCampaign,
    });
    db.campaign.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ ownerId: "someone-else" })
      .mockResolvedValueOnce({ ownerId: member.userId });
    db.campaignLink.create.mockResolvedValueOnce({ id: link.id });
    expect(await createCampaignLink(member, data)).toMatchObject({ ok: false });
    expect(await createCampaignLink(member, data)).toMatchObject({ ok: false });
    expect(db.campaignLink.create).not.toHaveBeenCalled();
    expect(await createCampaignLink(member, data)).toEqual({ ok: true, data: { id: link.id } });
    expect(db.campaign.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: link.campaignId, workspaceId } }));
    expect(db.campaignLink.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ workspaceId, code: expect.stringMatching(/^[\w-]{8}$/) }),
    }));
  });

  it("locks only qualified stages and records an authorized change with a reason", async () => {
    db.lead.updateMany.mockResolvedValue({ count: 1 });
    await lockQualifiedAttribution(db as unknown as Prisma.TransactionClient, workspaceId, "lead-a");
    expect(db.lead.updateMany).toHaveBeenCalledWith({
      where: { workspaceId, id: "lead-a", stage: { in: ["meeting", "proposal", "negotiation", "won"] }, attributionLockedAt: null },
      data: { attributionLockedAt: expect.any(Date) },
    });
    db.lead.findFirst.mockResolvedValue({ attributedCampaignId: "campaign-a", attributionLockedAt: new Date() });
    db.campaign.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "campaign-b" });
    const change = { leadId: "lead-a", campaignId: "campaign-b" };
    expect(await changeAttribution(member, { ...change, reason: " " })).toMatchObject({ ok: false });
    expect(await changeAttribution(member, { ...change, reason: "Confirmed with the client" })).toMatchObject({ ok: false });
    expect(db.attributionChange.create).not.toHaveBeenCalled();
    expect(await changeAttribution(member, { ...change, reason: "Confirmed with the client" })).toMatchObject({ ok: true });
    expect(db.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { workspaceId, id: "lead-a", ownerId: member.userId },
    }));
    expect(db.campaign.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId, id: "campaign-b" } }));
    expect(db.attributionChange.create).toHaveBeenCalledWith({ data: {
      workspaceId, leadId: "lead-a", changedBy: member.userId,
      fromCampaignId: "campaign-a", toCampaignId: "campaign-b", reason: "Confirmed with the client",
    } });
  });
});

describe("funnel", () => {
  it("reports untagged enquiries and leads as Unknown", async () => {
    db.lead.findMany.mockResolvedValue([{
      id: "lead-a", attributedCampaignId: null, createdAt: new Date(), stage: "prospect",
      attributionLockedAt: null, closedAt: null,
    }]);
    db.touchpoint.groupBy.mockResolvedValue([{ campaignId: null, _count: { _all: 1 } }]);
    db.payment.findMany.mockResolvedValue([]);
    const report = await campaignReport(workspaceId, null);
    expect(report.forCampaign(null)).toMatchObject({ enquiries: 1, leads: 1, qualified: 0, won: 0 });
    expect(report.forCampaign("campaign-a")).toMatchObject({ enquiries: 0, leads: 0 });
    expect(db.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ workspaceId, lead: expect.objectContaining({ workspaceId }) }),
    }));
  });

  it("counts bookings alongside enquiries, separately, per campaign and in totals", async () => {
    db.lead.findMany.mockResolvedValue([]);
    db.payment.findMany.mockResolvedValue([]);
    db.touchpoint.groupBy.mockResolvedValue([
      { campaignId: "campaign-a", kind: "website_enquiry", _count: { _all: 2 } },
      { campaignId: "campaign-a", kind: "booking", _count: { _all: 3 } },
      { campaignId: null, kind: "booking", _count: { _all: 1 } },
    ]);
    const report = await campaignReport(workspaceId, null);
    expect(db.touchpoint.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      by: ["campaignId", "kind"],
      where: expect.objectContaining({ kind: { in: ["website_enquiry", "booking"] } }),
    }));
    expect(report.forCampaign("campaign-a")).toMatchObject({ enquiries: 2, bookings: 3 });
    expect(report.forCampaign(null)).toMatchObject({ enquiries: 0, bookings: 1 });
    expect(report.totals).toMatchObject({ enquiries: 2, bookings: 4 });
  });

  it("counts events by date and keeps payments in separate currencies", () => {
    const from = new Date("2026-12-01");
    const result = summarizeFunnel([], 0, [
      { currency: "USD", amount: 10, receivedOn: from },
      { currency: "USD", amount: 15, receivedOn: from },
      { currency: "SLE", amount: 20, receivedOn: from },
      { currency: "USD", amount: 1000, receivedOn: new Date("2026-11-30") },
      { currency: "EUR", amount: 1000, receivedOn: new Date("2027-01-01") },
    ], funnelWindow("month", from));
    expect(result.cash).toEqual([{ currency: "USD", total: 25 }, { currency: "SLE", total: 20 }]);
  });
});
