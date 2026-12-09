import { beforeEach, describe, expect, it, vi } from "vitest";
import { escapeLinkedInCommentary, linkedInPostUrl, postingOrganizationIds } from "@/lib/marketing/linkedin/logic";
import { publishLinkedInText } from "@/lib/marketing/linkedin/client";
import { MetaRequestError } from "@/lib/marketing/meta/client";
import { publishToMeta } from "@/lib/marketing/meta/publish";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/marketing/meta/client", () => ({
  MetaRequestError: class extends Error { constructor(public outcome: string) { super(outcome); } },
  publishFacebookText: vi.fn(), getMetaPostUrl: vi.fn(), createInstagramImage: vi.fn(),
  getInstagramContainerStatus: vi.fn(), publishInstagramImage: vi.fn(),
}));
vi.mock("@/lib/marketing/linkedin/client", () => ({ publishLinkedInText: vi.fn() }));
vi.mock("@/lib/marketing/meta/credentials", () => ({ openMetaCredential: () => "token", metaAccountContext: vi.fn() }));
vi.mock("@/lib/marketing/assets/r2", () => ({ r2Storage: () => ({}), signAssetDownload: async () => "" }));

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
const account = { id: "account", platform: "linkedin", remoteId: "123", encryptedToken: "ciphertext", tokenExpiresAt: new Date(Date.now() + 86_400_000) };

describe("LinkedIn text rules", () => {
  it("escapes reserved little-text characters so copy is posted literally", () => {
    expect(escapeLinkedInCommentary("Hi @team (#1) [x] {y} <z> a_b*c~d|e\\f"))
      .toBe("Hi \\@team \\(\\#1\\) \\[x\\] \\{y\\} \\<z\\> a\\_b\\*c\\~d\\|e\\\\f");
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
    vi.mocked(publishLinkedInText).mockResolvedValue("urn:li:share:42");
  });

  it("records the attempt first, then saves the post and its link", async () => {
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: true });
    expect(db.marketingMetaPublicationAttempt.create).toHaveBeenCalledBefore(vi.mocked(publishLinkedInText));
    expect(publishLinkedInText).toHaveBeenCalledWith("123", "token", "ZZ LinkedIn post");
    expect(db.marketingPublication.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { publishedUrl: "https://www.linkedin.com/feed/update/urn:li:share:42/" },
    }));
  });

  it("refuses images, long posts and expired access without calling LinkedIn", async () => {
    db.marketingPublication.findFirst.mockResolvedValueOnce({ ...publication, version: { body: "x", assets: [{ asset: {} }] } });
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false });
    db.marketingPublication.findFirst.mockResolvedValueOnce({ ...publication, version: { body: "x".repeat(3001), assets: [] } });
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false });
    db.marketingMetaAccount.findFirst.mockResolvedValueOnce({ ...account, tokenExpiresAt: new Date(0) });
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false, error: expect.stringContaining("Reconnect") });
    expect(publishLinkedInText).not.toHaveBeenCalled();
  });

  it("keeps the attempt when LinkedIn's answer is unknown so nothing is sent twice", async () => {
    vi.mocked(publishLinkedInText).mockRejectedValue(new MetaRequestError("unknown"));
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false, error: expect.stringContaining("did not confirm") });
    expect(db.marketingMetaPublicationAttempt.deleteMany).not.toHaveBeenCalled();
  });

  it("clears the attempt when LinkedIn clearly rejects the post", async () => {
    vi.mocked(publishLinkedInText).mockRejectedValue(new MetaRequestError("rejected"));
    expect(await publishToMeta(ctx, "publication", 2)).toMatchObject({ ok: false });
    expect(db.marketingMetaPublicationAttempt.deleteMany).toHaveBeenCalled();
  });
});
