"use server";
import { getCurrentSession } from "@/lib/auth/session";
import { draftMarketingCopy } from "@/lib/marketing/draft-service";

export async function draftMarketingCopyAction(raw: unknown) {
  return draftMarketingCopy(await getCurrentSession(), raw);
}
