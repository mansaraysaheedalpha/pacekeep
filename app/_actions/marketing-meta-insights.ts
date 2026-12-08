"use server";

import { getCurrentSession } from "@/lib/auth/session";
import { readMetaPostInsights } from "@/lib/marketing/meta/insights-service";

export async function marketingMetaInsightsAction(publicationId: string) {
  return readMetaPostInsights(await getCurrentSession(), publicationId);
}
