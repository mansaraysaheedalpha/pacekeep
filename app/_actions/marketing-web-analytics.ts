"use server";

import { revalidatePath } from "next/cache";
import { getCurrentSession } from "@/lib/auth/session";
import {
  backfillWebAnalytics, saveWebAnalyticsSettings, testWebAnalyticsConnection,
} from "@/lib/marketing/web-analytics/service";

export async function saveWebAnalyticsSettingsAction(fields: FormData) {
  const result = await saveWebAnalyticsSettings(await getCurrentSession(), {
    ga4PropertyId: String(fields.get("ga4PropertyId") ?? ""),
    searchConsoleSiteUrl: String(fields.get("searchConsoleSiteUrl") ?? ""),
  });
  if (result.ok) revalidatePath("/marketing/analytics");
  return result;
}

export async function testWebAnalyticsConnectionAction() {
  return testWebAnalyticsConnection(await getCurrentSession());
}

export async function backfillWebAnalyticsAction() {
  const result = await backfillWebAnalytics(await getCurrentSession());
  revalidatePath("/marketing/analytics");
  revalidatePath("/marketing");
  return result;
}
