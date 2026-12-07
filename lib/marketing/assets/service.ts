import "server-only";

import { randomUUID } from "node:crypto";
import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { assetContentType, cleanAssetName, MAX_ASSET_BYTES } from "./logic";
import { fetchAsset, putAsset, r2Storage, removeAsset } from "./r2";

const STALE_UPLOAD_MS = 30 * 60 * 1000;
const fail = (status: number, error: string) => ({ ok: false as const, status, error });
const success = <T>(data: T) => ({ ok: true as const, data });

export async function listAssets(ctx: CurrentSession) {
  const assets = await prisma.marketingAsset.findMany({
    where: { workspaceId: ctx.workspaceId, ...(ctx.role === "admin" ? {} : { status: "ready" as const }) },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, status: true, sizeBytes: true, createdAt: true, _count: { select: { versions: true } } },
  });
  return assets.map(({ _count, createdAt, ...asset }) => ({
    ...asset, used: _count.versions > 0,
    canDelete: ctx.role === "admin" && _count.versions === 0 &&
      (asset.status !== "uploading" || createdAt.getTime() < Date.now() - STALE_UPLOAD_MS),
  }));
}

export async function uploadAsset(ctx: CurrentSession, name: string, bytes: Uint8Array) {
  if (!bytes.byteLength || bytes.byteLength > MAX_ASSET_BYTES) return fail(413, "Choose a file no larger than 4 MB.");
  const contentType = assetContentType(bytes);
  if (!contentType) return fail(415, "Choose a JPEG, PNG, GIF, WebP or PDF.");
  const storage = r2Storage();
  if (!storage) return fail(503, "Asset storage is unavailable in this deployment.");

  const id = randomUUID();
  const { workspaceId, userId } = ctx;
  const objectKey = `marketing/${workspaceId}/${id}`;
  const where = { id, workspaceId };
  await prisma.marketingAsset.create({
    data: { ...where, objectKey, name: cleanAssetName(name), contentType, sizeBytes: bytes.byteLength, uploadedBy: userId },
  });
  try {
    await putAsset(storage, objectKey, bytes, contentType);
    await prisma.marketingAsset.update({ where, data: { status: "ready" } });
  } catch {
    // Keep the key available for cleanup even if R2 committed before the request failed.
    await prisma.marketingAsset.updateMany({ where: { ...where, status: "uploading" }, data: { status: "failed" } }).catch(() => undefined);
    return fail(502, "Could not finish uploading the file. Try again.");
  }
  return success({ id });
}

export async function downloadAsset(ctx: CurrentSession, id: string) {
  const asset = await prisma.marketingAsset.findFirst({
    where: { id, workspaceId: ctx.workspaceId, status: "ready" },
    select: { name: true, objectKey: true, contentType: true, sizeBytes: true },
  });
  if (!asset) return fail(404, "Asset not found.");
  const storage = r2Storage();
  if (!storage) return fail(503, "Asset storage is unavailable in this deployment.");
  try {
    const object = await fetchAsset(storage, asset.objectKey);
    if (!object.Body || object.ContentLength !== asset.sizeBytes) return fail(502, "Could not read the stored file.");
    return success({ ...asset, body: object.Body.transformToWebStream() });
  } catch {
    return fail(502, "Could not read the stored file.");
  }
}

export async function deleteAsset(ctx: CurrentSession, id: string) {
  if (ctx.role !== "admin") return fail(403, "Only a workspace admin can delete assets.");
  const storage = r2Storage();
  if (!storage) return fail(503, "Asset storage is unavailable in this deployment.");
  const where = { id, workspaceId: ctx.workspaceId };
  const claim = await prisma.$transaction(async (tx) => {
    const asset = await tx.marketingAsset.findFirst({
      where, select: { objectKey: true, status: true, createdAt: true, _count: { select: { versions: true } } },
    });
    if (!asset) return fail(404, "Asset not found.");
    if (asset._count.versions) return fail(409, "This asset is linked to a saved content version.");
    if (asset.status === "uploading" && asset.createdAt.getTime() >= Date.now() - STALE_UPLOAD_MS) {
      return fail(409, "This upload is still in progress.");
    }
    await tx.marketingAsset.update({ where, data: { status: "deleting" } });
    return success(asset.objectKey);
  }, { isolationLevel: "Serializable" });
  if (!claim.ok) return claim;
  try {
    await removeAsset(storage, claim.data);
    await prisma.marketingAsset.deleteMany({ where: { ...where, status: "deleting" } });
    return success(null);
  } catch {
    return fail(502, "Could not finish deleting the file. Try again.");
  }
}
