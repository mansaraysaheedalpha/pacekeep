import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { listExperiments } from "@/lib/opportunities/service";
import { ExperimentsScreen } from "@/components/crm/experiments-screen";

export const metadata: Metadata = { title: "Sales experiments" };

export default async function ExperimentsPage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const rows = await listExperiments(session.workspaceId);
  return (
    <ExperimentsScreen
      rows={rows.map((e) => ({ id: e.id, name: e.name, status: e.status, channel: e.channel, outcome: e.outcome, segment: e.segment, tally: e.tally }))}
    />
  );
}
