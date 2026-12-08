import { beforeEach, describe, expect, it, vi } from "vitest";
import { MetaRequestError, getMetaPostUrl, publishFacebookText } from "@/lib/marketing/meta/client";
import { publishToMeta } from "@/lib/marketing/meta/publish";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/marketing/meta/client", () => ({
  MetaRequestError: class extends Error { constructor(public outcome: string) { super(outcome); } },
  publishFacebookText: vi.fn(),
  getMetaPostUrl: vi.fn(),
}));
vi.mock("@/lib/marketing/meta/credentials", () => ({ openMetaCredential: () => "token", metaAccountContext: vi.fn() }));

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  workspaceMember: { findUnique: vi.fn() },
  marketingPublication: { findFirst: vi.fn(), updateMany: vi.fn() },
  marketingContentVersion: { findFirst: vi.fn() },
  marketingMetaAccount: { findFirst: vi.fn() },
  marketingMetaPublicationAttempt: { create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

const ctx = { workspaceId: "workspace", userId: "publisher", role: "member" as const };
const target = { versionId: "version", destinationAccountId: "meta:account", revision: 2, scheduledAt: new Date(0) };
const publication = {
  ...target, contentId: "content", metaAttempt: null,
  version: { body: "ZZ Post", assets: [] }, decisions: [{ ...target, approved: true }],
};

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((work) => work(db));
  db.workspaceMember.findUnique.mockResolvedValue({
    canPublishMarketing: true, workspace: { marketingPublishingPaused: false },
  });
  db.marketingPublication.findFirst.mockResolvedValue(publication);
  db.marketingMetaAccount.findFirst.mockResolvedValue({ id: "account", platform: "facebook", remoteId: "123", encryptedToken: "ciphertext" });
  db.marketingContentVersion.findFirst.mockResolvedValue({ id: "version" });
  db.marketingMetaPublicationAttempt.updateMany.mockResolvedValue({ count: 1 });
  db.marketingPublication.updateMany.mockResolvedValue({ count: 1 });
  vi.mocked(publishFacebookText).mockResolvedValue("123_456");
  vi.mocked(getMetaPostUrl).mockResolvedValue("https://www.facebook.com/123/posts/456");
});

describe("connected Meta publishing", () => {
  it("claims a workspace-scoped publication before sending approved copy", async () => {
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: true });
    expect(db.marketingMetaAccount.findFirst).toHaveBeenCalledWith({
      where: { workspaceId: ctx.workspaceId, id: "account", encryptedToken: { not: null } },
    });
    expect(db.marketingMetaPublicationAttempt.create).toHaveBeenCalledBefore(vi.mocked(publishFacebookText));
    expect(publishFacebookText).toHaveBeenCalledWith("123", "token", "ZZ Post");
    expect(db.marketingMetaPublicationAttempt.updateMany).toHaveBeenCalledBefore(vi.mocked(getMetaPostUrl));
  });

  it("blocks an inaccessible account, an unapproved revision and a paused workspace", async () => {
    db.marketingMetaAccount.findFirst.mockResolvedValueOnce(null);
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false });
    expect(await publishToMeta(ctx, "publication", 1)).toMatchObject({ ok: false });
    db.workspaceMember.findUnique.mockResolvedValueOnce({
      canPublishMarketing: true, workspace: { marketingPublishingPaused: true },
    });
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false });
    expect(publishFacebookText).not.toHaveBeenCalled();
    expect(db.marketingMetaPublicationAttempt.create).not.toHaveBeenCalled();
  });

  it("keeps the attempt after an ambiguous result and blocks repeat sends", async () => {
    vi.mocked(publishFacebookText).mockRejectedValueOnce(new MetaRequestError("unknown"));
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false });
    db.marketingPublication.findFirst.mockResolvedValueOnce({ ...publication, metaAttempt: { remotePostId: null } });
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false });
    expect(publishFacebookText).toHaveBeenCalledTimes(1);
    expect(db.marketingMetaPublicationAttempt.deleteMany).not.toHaveBeenCalled();
  });

  it("refreshes the link for a known Meta post without publishing it again", async () => {
    db.marketingPublication.findFirst.mockResolvedValueOnce({
      ...publication, metaAttempt: { remotePostId: "123_456", publisherId: "original" },
    });
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: true });
    expect(getMetaPostUrl).toHaveBeenCalledWith("facebook", "123_456", "token");
    expect(publishFacebookText).not.toHaveBeenCalled();
  });
});
