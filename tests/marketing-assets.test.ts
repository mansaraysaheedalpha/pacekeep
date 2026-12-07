import { beforeEach, describe, expect, it, vi } from "vitest";
import { assetContentType, assetDisposition, cleanAssetName, MAX_ASSET_BYTES, sameAssetSet } from "@/lib/marketing/assets/logic";
import { deleteAsset, downloadAsset, uploadAsset } from "@/lib/marketing/assets/service";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  marketingAsset: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
}));
const r2 = vi.hoisted(() => ({ r2Storage: vi.fn(), putAsset: vi.fn(), fetchAsset: vi.fn(), removeAsset: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
vi.mock("@/lib/marketing/assets/r2", () => r2);

const admin = { workspaceId: "workspace-a", userId: "person-a", role: "admin" as const };
const member = { ...admin, role: "member" as const };
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
const asset = { id: "asset-a", name: "Test.png", sizeBytes: png.length, contentType: "image/png", objectKey: "marketing/workspace-a/asset-a" };

describe("Marketing assets", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    r2.r2Storage.mockReturnValue({ bucket: "bucket" });
    db.$transaction.mockImplementation((work) => work(db));
    db.marketingAsset.updateMany.mockResolvedValue({ count: 1 });
  });

  it("recognizes supported bytes and rejects HTML, SVG, and oversized files", async () => {
    const svg = new TextEncoder().encode("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>");
    expect(assetContentType(png)).toBe("image/png");
    expect(assetContentType(new TextEncoder().encode("%PDF-1.7"))).toBe("application/pdf");
    expect(await uploadAsset(member, "mislabeled.png", svg)).toMatchObject({ ok: false, status: 415 });
    expect(await uploadAsset(member, "large.png", new Uint8Array(MAX_ASSET_BYTES + 1))).toMatchObject({ ok: false, status: 413 });
    expect(db.marketingAsset.create).not.toHaveBeenCalled();
    expect(r2.putAsset).not.toHaveBeenCalled();
  });

  it("normalizes download names and compares attachment sets independent of order", () => {
    expect(cleanAssetName(" ../clear\n.png ")).toBe(".._clear_.png");
    expect(assetDisposition("image's.png")).toBe("attachment; filename*=UTF-8''image%27s.png");
    expect(sameAssetSet(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameAssetSet(["a"], ["a", "b"])).toBe(false);
  });

  it("uses scoped private keys and retains failed uploads for cleanup", async () => {
    r2.putAsset.mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce({});
    expect(await uploadAsset(member, "ZZ Photo.png", png)).toMatchObject({ ok: false, status: 502 });
    expect(db.marketingAsset.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        workspaceId: "workspace-a", uploadedBy: "person-a", name: "ZZ Photo.png",
        objectKey: expect.stringMatching(/^marketing\/workspace-a\/[\da-f-]+$/),
      }),
    });
    expect(db.marketingAsset.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ workspaceId: "workspace-a", status: "uploading" }),
      data: { status: "failed" },
    }));
    expect(await uploadAsset(member, "ZZ Photo.png", png)).toMatchObject({ ok: true });
    expect(db.marketingAsset.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "ready" } }));
  });

  it("loads objects only after finding a ready record in the session workspace", async () => {
    db.marketingAsset.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(asset);
    expect(await downloadAsset(member, "foreign")).toMatchObject({ ok: false, status: 404 });
    expect(r2.fetchAsset).not.toHaveBeenCalled();
    r2.fetchAsset.mockResolvedValue({ ContentLength: png.length, Body: { transformToWebStream: () => "stream" } });
    expect(await downloadAsset(member, "asset-a")).toMatchObject({ ok: true });
    expect(db.marketingAsset.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "asset-a", workspaceId: "workspace-a", status: "ready" },
    }));
  });

  it("keeps attached files and makes storage deletion retryable for admins", async () => {
    db.marketingAsset.findFirst.mockResolvedValueOnce({ ...asset, status: "ready", _count: { versions: 1 } })
      .mockResolvedValue({ ...asset, status: "deleting", _count: { versions: 0 } });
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
