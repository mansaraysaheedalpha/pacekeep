import { beforeEach, describe, expect, it, vi } from "vitest";
import { runContentCommand } from "@/lib/marketing/content-service";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  marketingPublication: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  marketingApproval: { create: vi.fn() },
  workspaceMember: { findUnique: vi.fn() },
  marketingContent: { findFirst: vi.fn() },
  marketingContentVersion: { create: vi.fn(), findFirst: vi.fn() },
  marketingMetaAccount: { findFirst: vi.fn() },
  marketingMetaPublicationAttempt: { deleteMany: vi.fn() },
  marketingAsset: { count: vi.fn() },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

const admin = { userId: "admin", workspaceId: "workspace-a", role: "admin" as const };
const member = { userId: "member", workspaceId: "workspace-a", role: "member" as const };
const publication = {
  id: "pub", versionId: "version", destinationAccountId: "Account",
  scheduledAt: new Date("2026-12-30T10:00Z"), revision: 2, submitted: true, publishedAt: null,
};
const decision = { ...publication, approved: true };
const record = { kind: "record", publicationId: "pub", revision: 2, url: "https://example.org/post" };

describe("marketing content commands", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation((work) => work(db));
  });

  it("allows admins to approve only the revision they reviewed in their workspace", async () => {
    db.marketingPublication.findFirst.mockResolvedValue({ ...publication, decisions: [] });
    const approve = { kind: "decide", publicationId: "pub", decision: "approve", revision: 2 };
    expect(await runContentCommand(member, approve)).toMatchObject({ ok: false });
    expect(await runContentCommand(admin, { ...approve, revision: 1 })).toMatchObject({ ok: false });
    expect(db.marketingApproval.create).not.toHaveBeenCalled();
    expect(await runContentCommand(admin, approve)).toMatchObject({ ok: true });
    expect(db.marketingPublication.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "pub", workspaceId: "workspace-a", content: { workspaceId: "workspace-a" } },
    }));
    expect(db.marketingApproval.create).toHaveBeenCalledWith({
      data: {
        publicationId: "pub", revision: 2, versionId: "version", destinationAccountId: "Account",
        scheduledAt: publication.scheduledAt, approved: true, reviewerId: "admin",
      },
    });
  });

  it("creates a new version and invalidates unpublished approvals only in the workspace", async () => {
    db.marketingContent.findFirst.mockResolvedValue({ campaignId: null, versions: [{ title: "Old", body: "Old", number: 1, assets: [] }] });
    db.marketingContentVersion.create.mockResolvedValue({ id: "version-2" });
    expect(await runContentCommand(member, {
      kind: "save", contentId: "content", campaignId: "", title: "New", body: "New",
    })).toMatchObject({ ok: true });
    expect(db.marketingContent.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "content", workspaceId: "workspace-a", authorId: "member" },
    }));
    expect(db.marketingPublication.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: "workspace-a", contentId: "content", publishedAt: null, metaAttempt: null },
      data: { versionId: "version-2", revision: { increment: 1 }, submitted: false },
    });
  });

  it("saves form line breaks as single breaks", async () => {
    db.marketingContent.findFirst.mockResolvedValue({ campaignId: null, versions: [{ title: "Old", body: "Old", number: 1, assets: [] }] });
    db.marketingContentVersion.create.mockResolvedValue({ id: "version-2" });
    await runContentCommand(member, { kind: "save", contentId: "content", campaignId: "", title: "New", body: "One\r\n\r\nTwo" });
    expect(db.marketingContentVersion.create).toHaveBeenCalledWith({ data: expect.objectContaining({ body: "One\n\nTwo" }) });
  });

  it("validates attachment workspace and invalidates approval for an attachment-only edit", async () => {
    const assetId = "3dd7efb2-4a8a-4c32-ae92-0d18e3c9fed9";
    const edit = { kind: "save", contentId: "content", campaignId: "", title: "Copy", body: "Copy", assetIds: [assetId] };
    db.marketingAsset.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    db.marketingContent.findFirst.mockResolvedValue({ campaignId: null, versions: [{ title: "Copy", body: "Copy", number: 1, assets: [] }] });
    db.marketingContentVersion.create.mockResolvedValue({ id: "version-2" });
    expect(await runContentCommand(member, edit)).toMatchObject({ ok: false });
    expect(db.marketingContentVersion.create).not.toHaveBeenCalled();
    expect(await runContentCommand(member, edit)).toMatchObject({ ok: true });
    expect(db.marketingAsset.count).toHaveBeenCalledWith({ where: {
      workspaceId: "workspace-a", status: "ready", id: { in: [assetId] },
    } });
    expect(db.marketingContentVersion.create).toHaveBeenCalledWith({ data: {
      contentId: "content", number: 2, title: "Copy", body: "Copy", assets: { create: [{ assetId }] },
    } });
    expect(db.marketingPublication.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: "workspace-a", contentId: "content", publishedAt: null, metaAttempt: null },
      data: { versionId: "version-2", revision: { increment: 1 }, submitted: false },
    });
  });

  it("blocks recording when the publisher lacks permission, publishing is paused or approval is stale", async () => {
    db.marketingPublication.findFirst.mockResolvedValue({ ...publication, decisions: [decision] });
    db.workspaceMember.findUnique.mockResolvedValueOnce({ canPublishMarketing: false })
      .mockResolvedValueOnce({ canPublishMarketing: true, workspace: { marketingPublishingPaused: true } })
      .mockResolvedValueOnce({ canPublishMarketing: true, workspace: { marketingPublishingPaused: false } });
    expect(await runContentCommand(admin, record)).toMatchObject({ ok: false });
    expect(await runContentCommand(member, record)).toMatchObject({ ok: false });
    expect(await runContentCommand(member, { ...record, revision: 1 })).toMatchObject({ ok: false });
    expect(db.marketingPublication.update).not.toHaveBeenCalled();
  });

  it("records a link once and accepts a retry with the same link", async () => {
    db.marketingPublication.findFirst.mockResolvedValueOnce({ ...publication, decisions: [decision] })
      .mockResolvedValue({ ...publication, decisions: [decision], publishedAt: new Date(), publishedUrl: record.url });
    db.workspaceMember.findUnique.mockResolvedValue({ canPublishMarketing: true, workspace: { marketingPublishingPaused: false } });
    expect(await runContentCommand(member, record)).toMatchObject({ ok: true });
    expect(await runContentCommand(member, record)).toMatchObject({ ok: true });
    expect(await runContentCommand(member, { ...record, url: "https://example.org/other" })).toMatchObject({ ok: false });
    expect(db.marketingPublication.update).toHaveBeenCalledTimes(1);
  });

  it("allows admins to cancel safe image preparation after disconnect but protects ambiguous sends", async () => {
    const attempt = { revision: 2, remotePostId: null, canResumePreparation: true, startedAt: new Date() };
    const connected = { ...publication, destinationAccountId: "meta:account", decisions: [decision] };
    db.marketingPublication.findFirst.mockResolvedValueOnce({
      ...connected, metaAttempt: { ...attempt, canResumePreparation: false },
    }).mockResolvedValueOnce({ ...connected, metaAttempt: attempt });
    db.marketingMetaAccount.findFirst.mockResolvedValue({ platform: "instagram" });
    db.marketingContentVersion.findFirst.mockResolvedValue({ id: "latest-version" });
    const cancel = { kind: "resolveMeta", publicationId: "pub", revision: 2, resolution: "cancelPreparation", url: "", confirm: "yes" };
    expect(await runContentCommand(member, cancel)).toMatchObject({ ok: false });
    expect(await runContentCommand(admin, cancel)).toMatchObject({ ok: false });
    expect(db.marketingMetaPublicationAttempt.deleteMany).not.toHaveBeenCalled();
    expect(await runContentCommand(admin, cancel)).toMatchObject({ ok: true });
    expect(db.marketingPublication.update).toHaveBeenCalledWith({
      where: { id: "pub", workspaceId: admin.workspaceId },
      data: { versionId: "latest-version", revision: { increment: 1 }, submitted: false },
    });
  });
});
