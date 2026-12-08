import "server-only";

import { randomUUID } from "node:crypto";
import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { ASSET_TYPES, isAssetType, UPLOAD_COMPLETION_SECONDS } from "./constants";
import { assetDisposition, cleanAssetName } from "./logic";
import { r2Storage, removeAsset, signAssetDownload, signAssetUpload, verifyAssetUpload } from "./r2";

const fail = (status: number, error: string) => ({ ok: false as const, status, error });
const success = <T>(data: T) => ({ ok: true as const, data });

export async function listAssets(ctx: CurrentSession) {
  const assets = await prisma.marketingAsset.findMany({
    where: { workspaceId: ctx.workspaceId, ...(ctx.role === "admin" ? {} : { status: "ready" as const }) },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, status: true, sizeBytes: true, _count: { select: { versions: true, brandFiles: true, briefAssets: true } } },
  });
  return assets.map(({ _count, ...asset }) => ({
    ...asset, used: (_count.versions + _count.brandFiles + _count.briefAssets) > 0, canDelete: ctx.role === "admin" && (_count.versions + _count.brandFiles + _count.briefAssets) === 0,
  }));
}

export async function prepareAssetUpload(ctx: CurrentSession, request: {
  workspaceId: string; name: string; contentType: string; sizeBytes: number;
}) {
  // Asset uploads use the existing workspace-member permission.
  if (request.workspaceId !== ctx.workspaceId || !["member", "admin"].includes(ctx.role)) {
    return fail(403, "You cannot upload assets to this workspace.");
  }
  const { contentType, sizeBytes } = request;
  if (!isAssetType(contentType)) return fail(415, "Choose a supported image, PDF or video.");
  const limit = ASSET_TYPES[contentType].limit;
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > limit) {
    return fail(413, `Choose a nonempty file no larger than ${limit / 1_000_000} MB for this type.`);
  }
  const storage = r2Storage();
  if (!storage) return fail(503, "Asset storage is unavailable in this deployment.");

  const id = randomUUID();
  const { workspaceId, userId } = ctx;
  const upload = {
    id, workspaceId, uploadedBy: userId, objectKey: `marketing/${workspaceId}/${id}`,
    name: cleanAssetName(request.name), contentType, sizeBytes,
    expiresAt: new Date(Date.now() + UPLOAD_COMPLETION_SECONDS * 1000),
  };
  const url = await signAssetUpload(storage, upload);
  await prisma.marketingAssetUpload.create({ data: upload });
  return success({ id, url, headers: {
    "Content-Type": contentType, "If-None-Match": "*",
    "Content-Disposition": assetDisposition(upload.name), "Cache-Control": "private, no-store",
  } });
}

export async function completeAssetUpload(ctx: CurrentSession, id: string) {
  const where = { id, workspaceId: ctx.workspaceId, uploadedBy: ctx.userId };
  if (!["admin", "member"].includes(ctx.role)) return fail(403, "You cannot upload assets to this workspace.");
  const upload = await prisma.marketingAssetUpload.findFirst({ where });
  if (!upload) return fail(404, "Upload not found. Start the upload again.");
  if (upload.completedAt) {
    const asset = await prisma.marketingAsset.findFirst({ where: { ...where, status: "ready" }, select: { id: true } });
    return asset ? success(asset) : fail(404, "This asset was deleted. Start a new upload.");
  }
  if (upload.expiresAt.getTime() <= Date.now()) return fail(410, "The upload expired. Start it again.");
  const storage = r2Storage();
  if (!storage) return fail(503, "Asset storage is unavailable in this deployment.");
  try {
    if (!(await verifyAssetUpload(storage, upload))) {
      return fail(422, "The stored file does not match the expected size or file type. Check the file and try again.");
    }
  } catch {
    return fail(502, "Could not verify that R2 received the file. Try again.");
  }
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const claim = await tx.marketingAssetUpload.updateMany({
      where: { ...where, completedAt: null, expiresAt: { gt: now } },
      data: { completedAt: now },
    });
    if (!claim.count) {
      const asset = await tx.marketingAsset.findFirst({ where: { ...where, status: "ready" }, select: { id: true } });
      return asset ? success(asset) : fail(410, "The upload expired or was deleted. Start it again.");
    }
    const { objectKey, name, contentType, sizeBytes } = upload;
    const asset = await tx.marketingAsset.create({
      data: { ...where, objectKey, name, contentType, sizeBytes, status: "ready" }, select: { id: true },
    });
    return success(asset);
  });
}

export async function downloadAsset(ctx: CurrentSession, id: string) {
  const asset = await prisma.marketingAsset.findFirst({
    where: { id, workspaceId: ctx.workspaceId, status: "ready" },
    select: { objectKey: true },
  });
  if (!asset) return fail(404, "Asset not found.");
  const storage = r2Storage();
  if (!storage) return fail(503, "Asset storage is unavailable in this deployment.");
  try {
    return success({ url: await signAssetDownload(storage, asset.objectKey) });
  } catch {
    return fail(502, "Could not create a download link. Try again.");
  }
}

export async function deleteAsset(ctx: CurrentSession, id: string) {
  if (ctx.role !== "admin") return fail(403, "Only a workspace admin can delete assets.");
  const storage = r2Storage();
  if (!storage) return fail(503, "Asset storage is unavailable in this deployment.");
  const where = { id, workspaceId: ctx.workspaceId };
  const claim = await prisma.$transaction(async (tx) => {
    const asset = await tx.marketingAsset.findFirst({
      where, select: { objectKey: true, _count: { select: { versions: true, brandFiles: true, briefAssets: true } } },
    });
    if (!asset) return fail(404, "Asset not found.");
    if (asset._count.versions || asset._count.brandFiles || asset._count.briefAssets) return fail(409, "Remove this asset from saved content, the brand kit or a creative brief before deleting it.");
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
