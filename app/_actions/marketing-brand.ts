"use server";
import { revalidatePath } from "next/cache";
import { getCurrentSession } from "@/lib/auth/session";
import { saveBrandKit } from "@/lib/marketing/brand-service";

export async function saveBrandKitAction(raw: unknown) {
  const result = await saveBrandKit(await getCurrentSession(), raw);
  if (result.ok) {
    revalidatePath("/marketing/brand");
    revalidatePath("/settings/company-facts");
  }
  return result;
}
