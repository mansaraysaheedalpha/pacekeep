"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getOptionalSession } from "@/lib/auth/session";
import { completeAssetUpload, deleteAsset, prepareAssetUpload } from "@/lib/marketing/assets/service";

const uploadRequest = z.object({
  workspaceId: z.string().min(1).max(128),
  name: z.string().trim().min(1).max(512),
  contentType: z.string().max(100),
  sizeBytes: z.number().int().positive(),
});

export async function prepareMarketingAssetUploadAction(raw: unknown) {
  const session = await getOptionalSession();
  if (!session) return { ok: false as const, error: "Sign in to upload assets." };
  const parsed = uploadRequest.safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: "Choose a valid file to upload." };
  return prepareAssetUpload(session, parsed.data);
}

export async function completeMarketingAssetUploadAction(raw: unknown) {
  const session = await getOptionalSession();
  if (!session) return { ok: false as const, error: "Sign in to finish uploading." };
  const id = z.uuid().safeParse(raw);
  if (!id.success) return { ok: false as const, error: "Upload not found." };
  const result = await completeAssetUpload(session, id.data);
  if (result.ok) revalidatePath("/marketing/assets");
  return result;
}

export async function deleteMarketingAssetAction(raw: unknown) {
  const session = await getOptionalSession();
  if (!session) return { ok: false as const, error: "Sign in to delete assets." };
  const id = z.uuid().safeParse(raw);
  if (!id.success) return { ok: false as const, error: "Asset not found." };
  const result = await deleteAsset(session, id.data);
  if (result.ok) {
    revalidatePath("/marketing/assets");
    revalidatePath("/marketing/content");
  }
  return result;
}
