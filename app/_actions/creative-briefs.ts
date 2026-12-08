"use server";
import { revalidatePath } from "next/cache";
import { getCurrentSession } from "@/lib/auth/session";
import { runBriefCommand } from "@/lib/marketing/brief-service";

export async function creativeBriefAction(raw: unknown) {
  const result = await runBriefCommand(await getCurrentSession(), raw);
  if (result.ok) {
    revalidatePath("/marketing/content");
    revalidatePath("/marketing/content/briefs");
    revalidatePath(`/marketing/content/briefs/${result.data.id}`);
    revalidatePath("/notifications");
  }
  return result;
}
