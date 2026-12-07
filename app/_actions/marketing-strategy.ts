"use server";

import { revalidatePath } from "next/cache";
import { getCurrentSession } from "@/lib/auth/session";
import { runStrategyCommand } from "@/lib/marketing/strategy-service";

export async function marketingStrategyAction(form: FormData) {
  const result = await runStrategyCommand(await getCurrentSession(), {
    ...Object.fromEntries(form), channels: form.getAll("channels"), projectIds: form.getAll("projectIds"),
  });
  if (result.ok) {
    revalidatePath("/marketing/strategy");
    revalidatePath("/marketing/strategy/[id]", "page");
    revalidatePath("/marketing/campaigns/[id]", "page");
    revalidatePath("/settings/company-facts");
  }
  return result;
}
