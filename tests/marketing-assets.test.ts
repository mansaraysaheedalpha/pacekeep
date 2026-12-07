import { beforeEach, describe, expect, it, vi } from "vitest";
import { ASSET_TYPES } from "@/lib/marketing/assets/constants";
import { assetContentType, assetDisposition, cleanAssetName, sameAssetSet } from "@/lib/marketing/assets/logic";
import { completeAssetUpload, deleteAsset, downloadAsset, prepareAssetUpload } from "@/lib/marketing/assets/service";
import { cleanExpiredAssetUploads } from "@/lib/marketing/assets/cleanup";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  marketingAsset: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
  marketingAssetUpload: { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
}));
const r2 = vi.hoisted(() => ({
  r2Storage: vi.fn(), signAssetUpload: vi.fn(), verifyAssetUpload: vi.fn(), signAssetDownload: vi.fn(), removeAsset: vi.fn(),
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
vi.mock("@/lib/marketing/assets/r2", () => r2);

const admin = { workspaceId: "workspace-a", userId: "person-a", role: "admin" as const };
const member = { ...admin, role: "member" as const };
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
const asset = { id: "asset-a", name: "ZZ Photo.png", sizeBytes: png.length, contentType: "image/png", objectKey: "marketing/workspace-a/asset-a" };
const request = { workspaceId: member.workspaceId, name: asset.name, sizeBytes: asset.sizeBytes, contentType: asset.contentType };

describe("Marketing assets", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    r2.r2Storage.mockReturnValue({ bucket: "bucket" });
    db.$transaction.mockImplementation((work) => work(db));
    db.marketingAssetUpload.updateMany.mockResolvedValue({ count: 1 });
    db.marketingAssetUpload.findFirst.mockResolvedValue({ ...asset, expiresAt: new Date(Date.now() + 60_000), completedAt: null });
  });

  it("recognizes supported bytes and rejects HTML and SVG", () => {
    const encode = (text: string) => new TextEncoder().encode(text);
    expect(assetContentType(png)).toBe("image/png");
    expect(assetContentType(encode("%PDF-1.7"))).toBe("application/pdf");
    expect(assetContentType(encode("<svg></svg>"))).toBeNull();
    expect(assetContentType(encode("\0\0\0\x14ftypmp42\0\0\0\0isom"))).toBe("video/mp4");
    expect(assetContentType(encode("\0\0\0\x14ftypqt  \0\0\0\0qt  "))).toBe("video/quicktime");
    expect(assetContentType(Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x87, 0x42, 0x82, 0x84, 119, 101, 98, 109]))).toBe("video/webm");
    expect(assetContentType(Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x88, 0x42, 0x82, 0x85, 109, 107, 118, 0, 0]))).toBeNull();
  });

  it("normalizes download names and compares attachment sets independent of order", () => {
    expect(cleanAssetName(" ../clear\n.png ")).toBe(".._clear_.png");
    expect(assetDisposition("image's.png")).toBe("attachment; filename*=UTF-8''image%27s.png");
    expect(sameAssetSet(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameAssetSet(["a"], ["a", "b"])).toBe(false);
  });

  it("refuses presigning across workspaces, for unsupported types and for every type over its limit", async () => {
    expect(await prepareAssetUpload(member, { ...request, workspaceId: "workspace-b" })).toMatchObject({ ok: false, status: 403 });
    expect(await prepareAssetUpload(member, { ...request, contentType: "image/svg+xml" })).toMatchObject({ ok: false, status: 415 });
    for (const [contentType, { limit }] of Object.entries(ASSET_TYPES)) {
      expect(await prepareAssetUpload(member, { ...request, contentType, sizeBytes: limit + 1 })).toMatchObject({ ok: false, status: 413 });
    }
    expect(r2.signAssetUpload).not.toHaveBeenCalled();
    expect(db.marketingAssetUpload.create).not.toHaveBeenCalled();
  });

  it("issues a workspace-scoped upload with no asset row", async () => {
    r2.signAssetUpload.mockResolvedValue("https://assets.example/signed-put");
    const result = await prepareAssetUpload(member, { ...request, contentType: "video/mp4", sizeBytes: 50_000_000 });
    expect(result).toMatchObject({ ok: true, data: { headers: { "If-None-Match": "*", "Content-Type": "video/mp4" } } });
    expect(db.marketingAssetUpload.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        workspaceId: "workspace-a", uploadedBy: "person-a", name: "ZZ Photo.png",
        objectKey: expect.stringMatching(/^marketing\/workspace-a\/[\da-f-]+$/),
      }),
    });
    expect(db.marketingAsset.create).not.toHaveBeenCalled();
  });

  it("scopes completion to the issuing workspace and user and refuses mismatches before writing", async () => {
    db.marketingAssetUpload.findFirst.mockResolvedValueOnce(null);
    expect(await completeAssetUpload({ ...member, workspaceId: "workspace-b" }, "asset-a")).toMatchObject({ ok: false, status: 404 });
    expect(db.marketingAssetUpload.findFirst).toHaveBeenCalledWith({
      where: { id: "asset-a", workspaceId: "workspace-b", uploadedBy: "person-a" },
    });
    expect(r2.verifyAssetUpload).not.toHaveBeenCalled();
    r2.verifyAssetUpload.mockResolvedValue(false);
    expect(await completeAssetUpload(member, "asset-a")).toMatchObject({ ok: false, status: 422 });
    expect(db.marketingAsset.create).not.toHaveBeenCalled();
    expect(db.marketingAssetUpload.updateMany).not.toHaveBeenCalled();
  });

  it("creates the ready asset and returns the same one on a repeated completion", async () => {
    r2.verifyAssetUpload.mockResolvedValue(true);
    db.marketingAsset.create.mockResolvedValue({ id: "asset-a" });
    expect(await completeAssetUpload(member, "asset-a")).toEqual({ ok: true, data: { id: "asset-a" } });
    expect(db.marketingAsset.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ ...asset, workspaceId: member.workspaceId, status: "ready" }),
    }));
    db.marketingAssetUpload.findFirst.mockResolvedValue({ ...asset, completedAt: new Date() });
    db.marketingAsset.findFirst.mockResolvedValueOnce({ id: "asset-a" }).mockResolvedValueOnce(null);
    expect(await completeAssetUpload(member, "asset-a")).toMatchObject({ ok: true });
    expect(await completeAssetUpload(member, "asset-a")).toMatchObject({ ok: false, status: 404 });
    expect(db.marketingAsset.create).toHaveBeenCalledTimes(1);
  });

  it("signs downloads only for ready records in the session workspace", async () => {
    db.marketingAsset.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(asset);
    expect(await downloadAsset({ ...member, workspaceId: "workspace-b" }, "asset-a")).toMatchObject({ ok: false, status: 404 });
    expect(db.marketingAsset.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "asset-a", workspaceId: "workspace-b", status: "ready" },
    }));
    expect(r2.signAssetDownload).not.toHaveBeenCalled();
    r2.signAssetDownload.mockResolvedValue("https://assets.example/signed-get");
    expect(await downloadAsset(member, "asset-a")).toMatchObject({ ok: true, data: { url: "https://assets.example/signed-get" } });
  });

  it("cleans expired orphans and keeps files in the asset library", async () => {
    const saved = { ...asset, workspaceId: "workspace-a", completedAt: new Date() };
    const orphan = { ...saved, id: "orphan-a", objectKey: "marketing/workspace-a/orphan-a", completedAt: null };
    db.marketingAssetUpload.findMany.mockResolvedValue([saved, orphan]);
    db.marketingAsset.findFirst.mockResolvedValue({ id: saved.id });
    expect(await cleanExpiredAssetUploads(Date.now())).toEqual({ deleted: 1, failed: 0 });
    expect(r2.removeAsset).toHaveBeenCalledExactlyOnceWith({ bucket: "bucket" }, orphan.objectKey);
    expect(db.marketingAssetUpload.deleteMany).toHaveBeenCalledTimes(2);
  });

  it("keeps attached files and makes storage deletion retryable for admins", async () => {
    db.marketingAsset.findFirst.mockResolvedValueOnce({ ...asset, _count: { versions: 1 } })
      .mockResolvedValue({ ...asset, _count: { versions: 0 } });
    expect(await deleteAsset(member, "asset-a")).toMatchObject({ ok: false, status: 403 });
    expect(await deleteAsset(admin, "asset-a")).toMatchObject({ ok: false, status: 409 });
    expect(r2.removeAsset).not.toHaveBeenCalled();
    r2.removeAsset.mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce({});
    expect(await deleteAsset(admin, "asset-a")).toMatchObject({ ok: false, status: 502 });
    expect(db.marketingAsset.deleteMany).not.toHaveBeenCalled();
    expect(await deleteAsset(admin, "asset-a")).toMatchObject({ ok: true });
    expect(db.marketingAsset.deleteMany).toHaveBeenCalledWith({ where: { id: "asset-a", workspaceId: "workspace-a", status: "deleting" } });
  });
});
