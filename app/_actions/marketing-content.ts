"use server";

import { revalidatePath } from "next/cache";
import { getCurrentSession } from "@/lib/auth/session";
import { runContentCommand } from "@/lib/marketing/content-service";

type Result = { ok: true; data: null } | { ok: false; error: string };

export async function marketingContentAction(fields: FormData): Promise<Result> {
  const result = await runContentCommand(await getCurrentSession(), {
    ...Object.fromEntries(fields), assetIds: fields.getAll("assetIds"),
  });
  if (result.ok || fields.get("kind") === "publishMeta") revalidatePath("/marketing/content");
  return result;
}
