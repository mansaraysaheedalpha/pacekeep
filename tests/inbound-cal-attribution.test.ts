import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseCalAttribution, parseCalBooking, type ParsedCalBooking } from "@/lib/inbound/cal";
import { receiveCalBooking } from "@/lib/inbound/service";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  inboundKey: { update: vi.fn() },
  inboundLead: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  inboundSettings: { findUnique: vi.fn() },
  workspaceMember: { findMany: vi.fn(), findUnique: vi.fn() },
  lead: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  leadActivity: { create: vi.fn(), createMany: vi.fn() },
  campaignLink: { findFirst: vi.fn() },
  touchpoint: { create: vi.fn() },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

const workspaceId = "workspace-a";
const key = { workspaceId, id: "key-a" };
const link = {
  id: "link-a", code: "first123", workspaceId, campaignId: "campaign-a", channel: "linkedin",
  utmSource: "LinkedIn", utmMedium: "social", utmCampaign: "Launch", utmContent: null,
};

function booking(metadata: unknown, event = "BOOKING_CREATED"): ParsedCalBooking {
  const r = parseCalBooking({
    triggerEvent: event,
    payload: {
      uid: "bk_1", startTime: "2026-12-20T10:00:00Z",
      attendees: [{ name: "ZZ Test", email: "zz@example.org", timeZone: "UTC" }],
      metadata,
    },
  });
  if (!r.ok || !("data" in r)) throw new Error("parse failed");
  return r.data;
}

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((work) => work(db));
  db.inboundKey.update.mockResolvedValue({});
  db.inboundLead.create.mockResolvedValue({ id: "inbound-a" });
  db.workspaceMember.findMany.mockResolvedValue([]);
  db.lead.findMany.mockResolvedValue([]);
  db.lead.create.mockResolvedValue({ id: "lead-a", company: "ZZ Test", email: "zz@example.org", ownerId: null, stage: "prospect" });
  db.touchpoint.create.mockResolvedValue({ id: "touch-a" });
});

describe("Cal booking metadata", () => {
  it("parses the attribution keys", () => {
    const meta = {
      pkCode: "first123", utmSource: "LinkedIn", utmMedium: "social", utmCampaign: "Launch",
      utmContent: "Post 1", utmTerm: "web", landingUrl: "/lp/web?x=1", videoCallUrl: "https://meet",
    };
    expect(booking(meta).attribution).toEqual({
      pkCode: "first123", utmSource: "LinkedIn", utmMedium: "social", utmCampaign: "Launch",
      utmContent: "Post 1", utmTerm: "web", landingUrl: "/lp/web?x=1",
    });
    expect(booking(undefined).attribution).toEqual({});
  });

  it("drops invalid values one by one without rejecting the booking", () => {
    const r = parseCalBooking({
      triggerEvent: "BOOKING_CREATED",
      payload: { uid: "bk_2", metadata: { pkCode: "bad code!", utmSource: "x".repeat(161), utmMedium: 5, utmCampaign: "ok", landingUrl: "https://evil.example/x" } },
    });
    expect(r.ok && "data" in r && r.data.attribution).toEqual({ utmCampaign: "ok" });
    expect(parseCalAttribution({ pkCode: "a".repeat(65), landingUrl: "//evil.example" })).toEqual({});
    expect(parseCalAttribution("nope")).toEqual({});
    expect(parseCalAttribution([1])).toEqual({});
  });
});

describe("receiveCalBooking attribution", () => {
  it("records a booking touchpoint with the campaign and sets first touch on a new lead", async () => {
    db.campaignLink.findFirst.mockResolvedValue(link);
    expect(await receiveCalBooking(key, booking({ pkCode: "first123", landingUrl: "/lp/web?x=1" })))
      .toEqual({ status: 201, leadId: "lead-a" });
    expect(db.campaignLink.findFirst).toHaveBeenCalledWith({ where: { workspaceId, code: "first123", campaign: { workspaceId } } });
    expect(db.touchpoint.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        kind: "booking", campaignId: "campaign-a", campaignLinkId: "link-a", inboundLeadId: "inbound-a", landingUrl: "/lp/web", evidence: "verified",
      }),
    }));
    expect(db.lead.update).toHaveBeenCalledWith({
      where: { id: "lead-a", workspaceId },
      data: { lastTouchpointId: "touch-a", firstTouchpointId: "touch-a", attributedCampaignId: "campaign-a" },
    });
  });

  it("preserves an existing lead's first touch", async () => {
    db.campaignLink.findFirst.mockResolvedValue(link);
    db.lead.findMany.mockResolvedValue([{ id: "lead-old", company: "ZZ Test", email: "zz@example.org", ownerId: null, stage: "contacted" }]);
    expect(await receiveCalBooking(key, booking({ pkCode: "first123" }))).toEqual({ status: 200, leadId: "lead-old" });
    expect(db.lead.create).not.toHaveBeenCalled();
    expect(db.lead.update).toHaveBeenCalledWith({ where: { id: "lead-old", workspaceId }, data: { lastTouchpointId: "touch-a" } });
    for (const [arg] of db.lead.update.mock.calls) {
      expect(arg.data).not.toHaveProperty("firstTouchpointId");
      expect(arg.data).not.toHaveProperty("attributedCampaignId");
    }
  });

  it("records no touch for cancellations", async () => {
    db.inboundLead.findFirst.mockResolvedValue({ leadId: "lead-a" });
    db.lead.findFirst.mockResolvedValue({ id: "lead-a", company: "ZZ", email: null, ownerId: null, stage: "meeting" });
    await receiveCalBooking(key, booking({ pkCode: "first123" }, "BOOKING_CANCELLED"));
    expect(db.touchpoint.create).not.toHaveBeenCalled();
  });

  it("stays idempotent on replay: one lead, one touchpoint", async () => {
    db.inboundLead.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ leadId: "lead-a" });
    const b = booking({ utmSource: "newsletter" });
    expect(await receiveCalBooking(key, b)).toEqual({ status: 201, leadId: "lead-a" });
    expect(await receiveCalBooking(key, b)).toEqual({ status: 200, leadId: "lead-a", replay: true });
    expect(db.lead.create).toHaveBeenCalledTimes(1);
    expect(db.touchpoint.create).toHaveBeenCalledTimes(1);
    expect(db.touchpoint.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ kind: "booking", evidence: "utm_only", utmSource: "newsletter", campaignId: null }),
    }));
  });
});
