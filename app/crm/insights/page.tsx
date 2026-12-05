import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { computeInsights, type Period } from "@/lib/crm/insights";
import { InsightsScreen } from "@/components/crm/insights-screen";

export const metadata: Metadata = { title: "Sales insights" };

const PERIODS: Period[] = ["month", "quarter", "all"];

export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ period?: string; mine?: string }> }) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const sp = await searchParams;
  const period = (PERIODS as string[]).includes(sp.period ?? "") ? (sp.period as Period) : "month";
  const mine = sp.mine === "1";
  const data = await computeInsights(session.workspaceId, period, mine ? session.userId : undefined);
  return <InsightsScreen data={data} mine={mine} />;
}
