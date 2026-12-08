import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanDeletedWorkspaceAssets } from "@/lib/marketing/assets/workspace-cleanup";

vi.mock("server-only", () => ({}));
const queue = vi.hoisted(() => ({ findMany: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() }));
const r2 = vi.hoisted(() => ({ r2Storage: vi.fn(), removeAsset: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { marketingAssetDeletion: queue } }));
vi.mock("@/lib/marketing/assets/r2", () => r2);

describe("Deleted workspace asset cleanup", () => {
  const now = Date.parse("2026-12-08T03:00:00Z");
  const saved = "marketing/workspace-a/test-video";
  const retry = "marketing/workspace-b/test-image";

  beforeEach(() => vi.resetAllMocks());

  it("keeps pending cleanup when storage is unavailable", async () => {
    r2.r2Storage.mockReturnValue(null);
    expect(await cleanDeletedWorkspaceAssets(now)).toMatchObject({ deleted: 0, skipped: expect.any(String) });
    expect(queue.findMany).not.toHaveBeenCalled();
    expect(queue.deleteMany).not.toHaveBeenCalled();
  });

  it("uses only due queued keys and retains failures for another run", async () => {
    const storage = { bucket: "test" };
    r2.r2Storage.mockReturnValue(storage);
    queue.findMany.mockResolvedValue([{ objectKey: saved }, { objectKey: retry }]);
    r2.removeAsset.mockImplementation(async (_store, key) => {
      if (key === retry) throw new Error("R2 unavailable");
    });

    expect(await cleanDeletedWorkspaceAssets(now)).toEqual({ deleted: 1, failed: 1 });
    expect(queue.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { retryAt: { lte: new Date(now) } } }));
    expect(r2.removeAsset).toHaveBeenCalledWith(storage, saved);
    expect(r2.removeAsset).toHaveBeenCalledWith(storage, retry);
    expect(queue.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { objectKey: saved } });
    expect(queue.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { objectKey: retry }, data: { retryAt: new Date(now + 60 * 60 * 1000) },
    });
  });
});
