import "server-only";

import { prisma } from "@/lib/db/prisma";
import { r2Storage, removeAsset } from "./r2";

export async function cleanExpiredAssetUploads(now: number) {
  const storage = r2Storage();
  if (!storage) return { deleted: 0, skipped: "Asset storage is unavailable." };
  // Leave a full day after expiry for a PUT that started just before its URL expired.
  const cutoff = new Date(now - 24 * 60 * 60 * 1000);
  const uploads = await prisma.marketingAssetUpload.findMany({
    where: { expiresAt: { lt: cutoff } },
    orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
    take: 20,
    select: { id: true, workspaceId: true, objectKey: true, completedAt: true },
  });
  const results = await Promise.allSettled(uploads.map(async ({ id, workspaceId, objectKey, completedAt }) => {
    const where = { id, workspaceId, objectKey };
    const saved = completedAt && await prisma.marketingAsset.findFirst({ where, select: { id: true } });
    if (!saved) await removeAsset(storage, objectKey);
    await prisma.marketingAssetUpload.deleteMany({ where });
    return saved ? 0 : 1;
  }));
  return {
    deleted: results.reduce((count, result) => count + (result.status === "fulfilled" ? result.value : 0), 0),
    failed: results.filter((result) => result.status === "rejected").length,
  };
}
