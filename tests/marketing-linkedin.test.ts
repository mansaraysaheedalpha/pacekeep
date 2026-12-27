import { beforeEach, describe, expect, it, vi } from "vitest";
import { escapeLinkedInCommentary, linkedInPostUrl, postingOrganizationIds } from "@/lib/marketing/linkedin/logic";
import { publishLinkedInPost, uploadLinkedInImage, uploadLinkedInVideo, waitForLinkedInVideo } from "@/lib/marketing/linkedin/client";
import { MetaRequestError } from "@/lib/marketing/meta/client";
import { publishToMeta } from "@/lib/marketing/meta/publish";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/marketing/meta/client", () => ({
  MetaRequestError: class extends Error { constructor(public outcome: string) { super(outcome); } },
  publishFacebookText: vi.fn(), getMetaPostUrl: vi.fn(), createInstagramImage: vi.fn(),
  getInstagramContainerStatus: vi.fn(), publishInstagramImage: vi.fn(),
}));
vi.mock("@/lib/marketing/linkedin/client", () => ({
  publishLinkedInPost: vi.fn(), uploadLinkedInImage: vi.fn(), uploadLinkedInVideo: vi.fn(), waitForLinkedInVideo: vi.fn(),
}));
vi.mock("@/lib/marketing/meta/credentials", () => ({ openMetaCredential: () => "token", metaAccountContext: vi.fn() }));
vi.mock("@/lib/marketing/assets/r2", () => ({ r2Storage: () => ({}), signAssetDownload: async () => "", readAsset: async () => new Uint8Array([1]), readAssetRange: vi.fn() }));

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  workspaceMember: { findUnique: vi.fn() },
  marketingPublication: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  marketingContentVersion: { findFirst: vi.fn() },
  marketingMetaAccount: { findFirst: vi.fn() },
  marketingMetaPublicationAttempt: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

const ctx = { workspaceId: "workspace", userId: "publisher", role: "member" as const };
const target = { versionId: "version", destinationAccountId: "meta:account", revision: 2, scheduledAt: new Date(0) };
const publication = {
  ...target, contentId: "content", metaAttempt: null,
  version: { body: "ZZ LinkedIn post", assets: [] }, decisions: [{ ...target, approved: true }],
};
const image = { objectKey: "key", contentType: "image/png", sizeBytes: 1, status: "ready", workspaceId: "workspace" };
const video = { ...image, contentType: "video/mp4", sizeBytes: 5_000_000 };
const account = { id: "account", platform: "linkedin", remoteId: "123", encryptedToken: "ciphertext", tokenExpiresAt: new Date(Date.now() + 86_400_000) };

describe("LinkedIn text rules", () => {
  it("escapes reserved little-text characters so copy is posted literally", () => {
    expect(escapeLinkedInCommentary("Hi @team (#1) [x] {y} <z> a_b*c~d|e\\f"))
      .toBe("Hi \\@team \\(\\#1\\) \\[x\\] \\{y\\} \\<z\\> a\\_b\\*c\\~d\\|e\\\\f");
  });
  it("sends whole-word hashtags as links and leaves other # signs literal", () => {
    expect(escapeLinkedInCommentary("#Hospitality (#SierraLeone)")).toBe("{hashtag|\\#|Hospitality} \\({hashtag|\\#|SierraLeone}\\)");
    expect(escapeLinkedInCommentary("#2026goals")).toBe("{hashtag|\\#|2026goals}");
    expect(escapeLinkedInCommentary("No. #1, C#, https://x.com/a#top #a_b")).toBe("No. \\#1, C\\#, https://x.com/a\\#top \\#a\\_b");
  });
  it("builds view links only for LinkedIn post identifiers", () => {
    expect(linkedInPostUrl("urn:li:share:6844785523593134080")).toBe("https://www.linkedin.com/feed/update/urn:li:share:6844785523593134080/");
    expect(() => linkedInPostUrl("urn:li:share:1/../evil")).toThrow();
  });
  it("lists only approved organizations where the member can post", () => {
    expect(postingOrganizationIds([
      { role: "ADMINISTRATOR", state: "APPROVED", organizationTarget: "urn:li:organization:1" },
      { role: "CONTENT_ADMIN", state: "APPROVED", organization: "urn:li:organization:2" },
      { role: "ANALYST", state: "APPROVED", organization: "urn:li:organization:3" },
      { role: "ADMINISTRATOR", state: "REQUESTED", organization: "urn:li:organization:4" },
      { role: "ADMINISTRATOR", state: "APPROVED", organization: "urn:li:organization:1" },
    ])).toEqual(["1", "2"]);
  });
});

describe("connected LinkedIn publishing", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation((work) => work(db));
    db.workspaceMember.findUnique.mockResolvedValue({ canPublishMarketing: true, workspace: { marketingPublishingPaused: false } });
    db.marketingPublication.findFirst.mockResolvedValue(publication);
    db.marketingMetaAccount.findFirst.mockResolvedValue(account);
    db.marketingContentVersion.findFirst.mockResolvedValue({ id: "version" });
    db.marketingMetaPublicationAttempt.updateMany.mockResolvedValue({ count: 1 });
    db.marketingPublication.updateMany.mockResolvedValue({ count: 1 });
    vi.mocked(publishLinkedInPost).mockResolvedValue("urn:li:share:42");
  });

  it("records the attempt first, then saves the post and its link", async () => {
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: true });
    expect(db.marketingMetaPublicationAttempt.create).toHaveBeenCalledBefore(vi.mocked(publishLinkedInPost));
    expect(publishLinkedInPost).toHaveBeenCalledWith("123", "token", "ZZ LinkedIn post", undefined);
    expect(db.marketingPublication.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { publishedUrl: "https://www.linkedin.com/feed/update/urn:li:share:42/" },
    }));
  });

  it("refuses unsupported files, long posts and expired access without calling LinkedIn", async () => {
    const unsupported = [
      [{ asset: { ...video, contentType: "video/webm" } }], [{ asset: { ...video, sizeBytes: 74_999 } }], [{ asset: { ...video, sizeBytes: 200_000_001 } }], [{ asset: { ...image, sizeBytes: 8_000_001 } }],
      [{ asset: { ...image, status: "pending" } }], [{ asset: { ...image, workspaceId: "other" } }], [{ asset: image }, { asset: image }],
    ];
    for (const assets of unsupported) {
      db.marketingPublication.findFirst.mockResolvedValueOnce({ ...publication, version: { body: "x", assets } });
      expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false, error: expect.stringContaining("one ready file") });
    }
    expect(uploadLinkedInImage).not.toHaveBeenCalled();
    db.marketingPublication.findFirst.mockResolvedValueOnce({ ...publication, version: { body: "x".repeat(3001), assets: [] } });
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false });
    db.marketingMetaAccount.findFirst.mockResolvedValueOnce({ ...account, tokenExpiresAt: new Date(0) });
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false, error: expect.stringContaining("Reconnect") });
    expect(publishLinkedInPost).not.toHaveBeenCalled();
  });

  it("sends one line break for each line break in the form text", async () => {
    db.marketingPublication.findFirst.mockResolvedValue({ ...publication, version: { body: "One\r\n\r\nTwo", assets: [] } });
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: true });
    expect(publishLinkedInPost).toHaveBeenCalledWith("123", "token", "One\n\nTwo", undefined);
  });

  it("uploads the approved image before posting it", async () => {
    db.marketingPublication.findFirst.mockResolvedValue({ ...publication, version: { body: "x", assets: [{ asset: image }] } });
    vi.mocked(uploadLinkedInImage).mockResolvedValue("urn:li:image:abc");
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: true });
    expect(uploadLinkedInImage).toHaveBeenCalledWith("123", "token", new Uint8Array([1]), "image/png");
    expect(publishLinkedInPost).toHaveBeenCalledWith("123", "token", "x", "urn:li:image:abc");
  });

  it("posts nothing and allows a retry when the image fails", async () => {
    db.marketingPublication.findFirst.mockResolvedValue({ ...publication, version: { body: "x", assets: [{ asset: image }] } });
    vi.mocked(uploadLinkedInImage).mockRejectedValue(new MetaRequestError("unknown"));
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false, error: expect.stringContaining("nothing was posted") });
    expect(publishLinkedInPost).not.toHaveBeenCalled();
    expect(db.marketingMetaPublicationAttempt.deleteMany).toHaveBeenCalled();
  });

  describe("with a video", () => {
    const urn = "urn:li:video:abc";
    const withVideo = { ...publication, version: { body: "x", assets: [{ asset: video }] } };
    const waiting = { ...withVideo, metaAttempt: { remotePostId: null, remoteContainerId: urn, canResumePreparation: true, startedAt: new Date(0) } };
    beforeEach(() => {
      db.marketingPublication.findFirst.mockResolvedValue(withVideo);
      vi.mocked(uploadLinkedInVideo).mockResolvedValue(urn);
      vi.mocked(waitForLinkedInVideo).mockResolvedValue("ready");
    });

    it("uploads it, saves its identifier, then posts it once it is ready", async () => {
      expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: true });
      expect(uploadLinkedInVideo).toHaveBeenCalledWith("123", "token", 5_000_000, expect.any(Function));
      expect(db.marketingMetaPublicationAttempt.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { remoteContainerId: urn } }));
      expect(publishLinkedInPost).toHaveBeenCalledExactlyOnceWith("123", "token", "x", urn);
    });

    it("waits for a later check while LinkedIn is processing, without posting", async () => {
      vi.mocked(waitForLinkedInVideo).mockResolvedValue("processing");
      expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false, error: expect.stringContaining("Check LinkedIn video") });
      expect(db.marketingMetaPublicationAttempt.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: { canResumePreparation: true } }));
      expect(publishLinkedInPost).not.toHaveBeenCalled();
    });

    it("posts the video already uploaded when it is checked again", async () => {
      db.marketingPublication.findFirst.mockResolvedValue(waiting);
      expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: true });
      expect(uploadLinkedInVideo).not.toHaveBeenCalled();
      expect(publishLinkedInPost).toHaveBeenCalledExactlyOnceWith("123", "token", "x", urn);
    });

    it("keeps the uploaded video when a check cannot reach LinkedIn", async () => {
      db.marketingPublication.findFirst.mockResolvedValue(waiting);
      vi.mocked(waitForLinkedInVideo).mockRejectedValue(new MetaRequestError("unknown"));
      expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false, error: expect.stringContaining("Nothing is posted yet") });
      expect(db.marketingMetaPublicationAttempt.deleteMany).not.toHaveBeenCalled();
      expect(publishLinkedInPost).not.toHaveBeenCalled();
    });

    it.each(["upload", "processing"])("posts nothing and allows a fresh try when the %s fails", async (step) => {
      if (step === "upload") vi.mocked(uploadLinkedInVideo).mockRejectedValue(new Error("no"));
      else vi.mocked(waitForLinkedInVideo).mockResolvedValue("failed");
      expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false, error: expect.stringContaining("nothing was posted") });
      expect(db.marketingMetaPublicationAttempt.deleteMany).toHaveBeenCalled();
      expect(publishLinkedInPost).not.toHaveBeenCalled();
    });

    it("never resends when LinkedIn's answer to the post is unknown", async () => {
      vi.mocked(publishLinkedInPost).mockRejectedValue(new MetaRequestError("unknown"));
      expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false, error: expect.stringContaining("did not confirm") });
      expect(db.marketingMetaPublicationAttempt.deleteMany).not.toHaveBeenCalled();
      expect(db.marketingMetaPublicationAttempt.updateMany).not.toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ canResumePreparation: true }),
      }));
    });
  });

  it("does not post when publishing is paused during the upload", async () => {
    db.marketingPublication.findFirst.mockResolvedValue({ ...publication, version: { body: "x", assets: [{ asset: image }] } });
    vi.mocked(uploadLinkedInImage).mockImplementation(async () => {
      db.workspaceMember.findUnique.mockResolvedValue({ canPublishMarketing: true, workspace: { marketingPublishingPaused: true } });
      return "urn:li:image:abc";
    });
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false });
    expect(publishLinkedInPost).not.toHaveBeenCalled();
  });

  it("keeps the attempt when LinkedIn's answer is unknown so nothing is sent twice", async () => {
    vi.mocked(publishLinkedInPost).mockRejectedValue(new MetaRequestError("unknown"));
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false, error: expect.stringContaining("did not confirm") });
    expect(db.marketingMetaPublicationAttempt.deleteMany).not.toHaveBeenCalled();
  });

  it("clears the attempt when LinkedIn clearly rejects the post", async () => {
    vi.mocked(publishLinkedInPost).mockRejectedValue(new MetaRequestError("rejected"));
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false });
    expect(db.marketingMetaPublicationAttempt.deleteMany).toHaveBeenCalled();
  });
});
