"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { deleteAsset } from "@/lib/marketing/assets/service";

export async function deleteMarketingAssetAction(raw: unknown) {
  const session = await getCurrentSession();
  const id = z.uuid().safeParse(raw);
  if (!id.success) return { ok: false as const, error: "Asset not found." };
  const result = await deleteAsset(session, id.data);
  if (result.ok) {
    revalidatePath("/marketing/assets");
    revalidatePath("/marketing/content");
  }
  return result;
}
