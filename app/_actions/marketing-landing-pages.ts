"use server";

import { revalidatePath } from "next/cache";
import { getCurrentSession } from "@/lib/auth/session";
import { sectionsFromForm } from "@/lib/marketing/landing/logic";
import { runLandingCommand } from "@/lib/marketing/landing/service";

type Result = { ok: true; data: null } | { ok: false; error: string };

export async function landingPageAction(fields: FormData): Promise<Result> {
  const result = await runLandingCommand(await getCurrentSession(), {
    ...Object.fromEntries(fields),
    sections: sectionsFromForm(fields.getAll("sectionHeading"), fields.getAll("sectionBody")),
  });
  if (result.ok) revalidatePath("/marketing/landing-pages");
  return result;
}
