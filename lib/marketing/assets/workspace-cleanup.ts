import "server-only";

import { prisma } from "@/lib/db/prisma";
import { r2Storage, removeAsset } from "./r2";

export async function cleanDeletedWorkspaceAssets(now: number) {
  const storage = r2Storage();
  if (!storage) return { deleted: 0, failed: 0, skipped: "Asset storage is unavailable." };

  const pending = await prisma.marketingAssetDeletion.findMany({
    where: { retryAt: { lte: new Date(now) } },
    orderBy: [{ retryAt: "asc" }, { objectKey: "asc" }],
    take: 100,
    select: { objectKey: true },
  });
  const results = await Promise.allSettled(pending.map(async ({ objectKey }) => {
    try {
      await removeAsset(storage, objectKey);
      await prisma.marketingAssetDeletion.deleteMany({ where: { objectKey } });
    } catch (error) {
      await prisma.marketingAssetDeletion.updateMany({
        where: { objectKey },
        data: { retryAt: new Date(now + 60 * 60 * 1000) },
      });
      throw error;
    }
  }));
  const failed = results.filter((result) => result.status === "rejected").length;
  return { deleted: results.length - failed, failed };
}
