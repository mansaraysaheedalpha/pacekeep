import { beforeEach, describe, expect, it, vi } from "vitest";
import { normalizePostInsights } from "@/lib/marketing/meta/insights-logic";
import { readMetaPostInsights } from "@/lib/marketing/meta/insights-service";
import { getMetaPostInsights } from "@/lib/marketing/meta/client";
import { openMetaCredential } from "@/lib/marketing/meta/credentials";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/marketing/meta/client", () => ({ getMetaPostInsights: vi.fn(), MetaRequestError: Error }));
vi.mock("@/lib/marketing/meta/credentials", () => ({
  openMetaCredential: vi.fn(() => "decrypted"), metaAccountContext: vi.fn(() => "context"),
}));
const db = vi.hoisted(() => ({
  marketingPublication: { findFirst: vi.fn() },
  marketingMetaAccount: { findFirst: vi.fn() },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

const ctx = { workspaceId: "workspace-a", userId: "member", role: "member" as const };
const id = "clmt5pl1z00003b6aefc5h84p";
const post = { destinationAccountId: "meta:account", revision: 2, metaAttempt: { remotePostId: "123", revision: 2 } };

beforeEach(() => {
  vi.clearAllMocks();
  db.marketingPublication.findFirst.mockResolvedValue(post);
  db.marketingMetaAccount.findFirst.mockResolvedValue({
    platform: "instagram", remoteId: "456", encryptedToken: "publish-token", encryptedInsightsToken: "insights-token",
  });
  vi.mocked(getMetaPostInsights).mockResolvedValue([{ label: "Views", count: 12 }]);
});

describe("Meta post insights", () => {
  it("preserves zero, accepts lifetime totals and keeps unavailable metrics distinct", () => {
    expect(normalizePostInsights("instagram", [
      { name: "views", period: "lifetime", values: [{ value: 0 }] },
      { name: "reach", period: "lifetime", total_value: { value: 14 } },
      { name: "likes", period: "day", values: [{ value: 8 }] },
      { name: "shares", period: "lifetime", values: [{ value: "17" }] },
    ])).toEqual([
      { label: "Views", count: 0 }, { label: "Accounts reached", count: 14 },
      { label: "Likes", count: null }, { label: "Comments", count: null },
      { label: "Saves", count: null }, { label: "Shares", count: null },
    ]);
  });

  it("requires both the post and the account to belong to the active workspace", async () => {
    db.marketingPublication.findFirst.mockResolvedValueOnce(null);
    expect(await readMetaPostInsights(ctx, id)).toMatchObject({ ok: false });
    expect(db.marketingMetaAccount.findFirst).not.toHaveBeenCalled();
    expect(db.marketingPublication.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id, workspaceId: ctx.workspaceId, content: { workspaceId: ctx.workspaceId } }),
    }));
    db.marketingMetaAccount.findFirst.mockResolvedValueOnce(null);
    expect(await readMetaPostInsights(ctx, id)).toMatchObject({ ok: false });
    expect(db.marketingMetaAccount.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "account", workspaceId: ctx.workspaceId }),
    }));
    expect(getMetaPostInsights).not.toHaveBeenCalled();
  });

  it("uses Instagram's separate insights token and returns metrics without credentials", async () => {
    expect(await readMetaPostInsights(ctx, id)).toMatchObject({ ok: true, data: { metrics: [{ label: "Views", count: 12 }] } });
    expect(openMetaCredential).toHaveBeenCalledWith("insights-token", "context");
    expect(getMetaPostInsights).toHaveBeenCalledWith("instagram", "123", "decrypted");
  });

  it("uses the Page token for Facebook and asks older Instagram connections to reconnect", async () => {
    db.marketingMetaAccount.findFirst.mockResolvedValueOnce({
      platform: "instagram", remoteId: "456", encryptedToken: "publish-token", encryptedInsightsToken: null,
    }).mockResolvedValueOnce({
      platform: "facebook", remoteId: "456", encryptedToken: "page-token", encryptedInsightsToken: null,
    });
    expect(await readMetaPostInsights(ctx, id)).toMatchObject({ ok: false, error: expect.stringContaining("reconnect") });
    expect(getMetaPostInsights).not.toHaveBeenCalled();
    expect(await readMetaPostInsights(ctx, id)).toMatchObject({ ok: true });
    expect(openMetaCredential).toHaveBeenCalledWith("page-token", "context");
  });
});
