import "server-only";
import type { Prisma } from "@prisma/client";

export async function appendContentVersion(tx: Prisma.TransactionClient, workspaceId: string, contentId: string,
  version: { number: number; title: string; body: string }, assetIds: string[]) {
  const next = await tx.marketingContentVersion.create({
    data: { contentId, number: version.number + 1, title: version.title, body: version.body,
      ...(assetIds.length ? { assets: { create: assetIds.map((assetId) => ({ assetId })) } } : {}) },
  });
  await tx.marketingPublication.updateMany({
    where: { workspaceId, contentId, publishedAt: null, metaAttempt: null },
    data: { versionId: next.id, revision: { increment: 1 }, submitted: false },
  });
  return next;
}
