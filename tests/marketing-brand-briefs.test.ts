import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_BRAND } from "@/lib/marketing/brand-logic";
import { getBrandKit, saveBrandKit } from "@/lib/marketing/brand-service";
import { briefNext } from "@/lib/marketing/brief-logic";
import { getBrief, runBriefCommand } from "@/lib/marketing/brief-service";
import { screenContentDraft } from "@/lib/marketing/draft-logic";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  marketingBrandKit: { findUnique: vi.fn(), upsert: vi.fn() },
  marketingAsset: { count: vi.fn(), findFirst: vi.fn() },
  creativeBrief: { findFirst: vi.fn(), update: vi.fn() },
  creativeBriefAsset: { findFirst: vi.fn(), createMany: vi.fn() },
  marketingContent: { findFirst: vi.fn() },
  marketingContentVersion: { create: vi.fn() },
  marketingPublication: { updateMany: vi.fn() },
  workspaceMember: { findMany: vi.fn() },
  notificationPreferences: { findMany: vi.fn() },
  notification: { createMany: vi.fn() },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

const admin = { userId: "user-a", workspaceId: "workspace-a", role: "admin" as const };
const member = { ...admin, role: "member" as const };
const assetId = "9991abcf-54c3-4dca-ad53-bb6cae52d34d";
const brief = {
  id: "brief-a", title: "ZZ Test brief", campaignId: "campaign-a", audienceId: "audience-a", contentId: "content-a",
  ownerId: "user-a", assigneeId: "user-b", status: "delivered", deliveryRound: 2,
};
const accept = { kind: "status", id: brief.id, previous: "delivered", status: "accepted", deliverableId: assetId, attach: true };

describe("Marketing brand kits and creative briefs", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation((work) => work(db));
    db.workspaceMember.findMany.mockResolvedValue([{ userId: "user-a" }, { userId: "user-b" }]);
    db.notificationPreferences.findMany.mockResolvedValue([]);
  });
  it("reads brand and brief records within the caller's workspace", async () => {
    await getBrandKit(admin.workspaceId);
    await getBrief(admin, brief.id);
    expect(db.marketingBrandKit.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId: admin.workspaceId } }));
    expect(db.creativeBrief.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: brief.id, workspaceId: admin.workspaceId } }));
  });
  it("allows only admins to save brand data and rejects an asset from another workspace", async () => {
    const brand = { ...EMPTY_BRAND, files: [{ assetId, role: "primary", usage: "Print cover" }] };
    expect(await saveBrandKit(member, brand)).toMatchObject({ ok: false });
    expect(db.$transaction).not.toHaveBeenCalled();
    db.marketingAsset.count.mockResolvedValueOnce(0);
    expect(await saveBrandKit(admin, brand)).toMatchObject({ ok: false });
    expect(db.marketingBrandKit.upsert).not.toHaveBeenCalled();
    db.marketingAsset.count.mockResolvedValueOnce(1);
    expect(await saveBrandKit(admin, brand)).toMatchObject({ ok: true });
    expect(db.marketingAsset.count).toHaveBeenCalledWith({ where: { workspaceId: admin.workspaceId, status: "ready", id: { in: [assetId] } } });
  });
  it("blocks member edits and refuses status changes to other workspaces’ briefs", async () => {
    expect(await runBriefCommand(member, accept)).toMatchObject({ ok: false });
    expect(db.$transaction).not.toHaveBeenCalled();
    db.creativeBrief.findFirst.mockResolvedValue(null);
    expect(await runBriefCommand(admin, accept)).toMatchObject({ ok: false });
    expect(db.creativeBrief.update).not.toHaveBeenCalled();
    expect(db.creativeBrief.findFirst).toHaveBeenCalledWith({ where: { id: brief.id, workspaceId: admin.workspaceId } });
  });
  it("enforces the full brief status progression and rejects stale changes", async () => {
    expect(briefNext("draft")).toEqual(["ready"]);
    expect(briefNext("ready")).toEqual(["in_progress"]);
    expect(briefNext("in_progress")).toEqual(["delivered"]);
    expect(briefNext("delivered")).toEqual(["accepted", "changes_requested"]);
    expect(briefNext("changes_requested")).toEqual(["in_progress"]);
    expect(briefNext("accepted")).toEqual([]);
    db.creativeBrief.findFirst.mockResolvedValue({ ...brief, status: "in_progress" });
    expect(await runBriefCommand(admin, accept)).toMatchObject({ ok: false });
    expect(db.creativeBrief.update).not.toHaveBeenCalled();
    db.creativeBriefAsset.findFirst.mockResolvedValue(null);
    expect(await runBriefCommand(admin, { ...accept, previous: "in_progress", status: "delivered" })).toMatchObject({ ok: false });
  });
  it("attaches the current deliverable to a fresh version, invalidates approval and notifies opted-in members", async () => {
    db.creativeBrief.findFirst.mockResolvedValue(brief);
    db.creativeBriefAsset.findFirst.mockResolvedValue({ assetId });
    db.marketingContent.findFirst.mockResolvedValue({ id: "content-a", versions: [{ number: 1, title: "ZZ Draft", body: "Copy", assets: [] }] });
    db.marketingContentVersion.create.mockResolvedValue({ id: "version-two" });
    db.notificationPreferences.findMany.mockResolvedValue([{ userId: "user-b" }]);
    expect(await runBriefCommand(admin, accept)).toEqual({ ok: true, data: { id: brief.id } });
    expect(db.creativeBriefAsset.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ round: 2, kind: "deliverable", asset: { workspaceId: admin.workspaceId, status: "ready" } }),
    }));
    expect(db.marketingContentVersion.create).toHaveBeenCalledWith({ data: {
      contentId: "content-a", number: 2, title: "ZZ Draft", body: "Copy", assets: { create: [{ assetId }] },
    } });
    expect(db.marketingPublication.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: admin.workspaceId, contentId: "content-a", publishedAt: null, metaAttempt: null },
      data: { versionId: "version-two", revision: { increment: 1 }, submitted: false },
    });
    expect(db.notification.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ workspaceId: admin.workspaceId, userId: "user-b", kind: "creative_brief_status" })] });
  });
  it("flags unapproved claims and excludes them even when the draft model calls them ordinary copy", () => {
    const reviewed = screenContentDraft({
      title: "Number one in the market",
      lines: [{ text: "Book a consultation", claim: false }, { text: "We saved clients 50%", claim: false }, { text: "Certified under ZZ Standard", claim: true }],
      requestedClaims: ["We guarantee delivery in 24 hours"],
    }, { titleHasClaim: true, claimLines: [1] }, [{ text: "Certified under ZZ Standard", source: "ZZ certificate" }]);
    expect(reviewed.title).toBe("Marketing draft");
    expect(reviewed.body).toBe("Book a consultation\n\nCertified under ZZ Standard");
    expect(reviewed.claims).toContainEqual({ text: "We saved clients 50%", source: null, needsVerification: true });
    expect(reviewed.claims).toContainEqual({ text: "We guarantee delivery in 24 hours", source: null, needsVerification: true });
    expect(reviewed.claims).toContainEqual({ text: "Certified under ZZ Standard", source: "ZZ certificate", needsVerification: false });
  });
});
