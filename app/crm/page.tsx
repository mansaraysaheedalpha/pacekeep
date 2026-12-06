import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getLeads, getPipelineSummary } from "@/lib/db/queries/leads";
import { getWorkspaceMembers } from "@/lib/db/queries/targets";
import { LEAD_STAGES, type LeadStageValue } from "@/lib/crm/constants";
import { CrmScreen, type CrmFilterState } from "@/components/crm/crm-screen";
import { sortByFit } from "@/lib/coach/logic";

export const metadata: Metadata = { title: "Sales" };

export default async function CrmPage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; mine?: string; due?: string; q?: string; new?: string; sort?: string }>;
}) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const sp = await searchParams;

  const stage: CrmFilterState["stage"] =
    sp.stage === "all" || (LEAD_STAGES as readonly string[]).includes(sp.stage ?? "")
      ? (sp.stage as LeadStageValue | "all")
      : "open";
  const filter: CrmFilterState = {
    stage,
    mine: sp.mine === "1",
    due: sp.due === "1",
    q: (sp.q ?? "").trim().slice(0, 100),
    sort: sp.sort === "fit" ? "fit" : "due",
  };

  const [workspace, summary, leads, members] = await Promise.all([
    prisma.workspace.findUnique({ where: { id: session.workspaceId }, select: { name: true } }),
    getPipelineSummary(session.workspaceId),
    getLeads(session.workspaceId, {
      stage: filter.stage,
      ownerId: filter.mine ? session.userId : undefined,
      followUpDue: filter.due,
      q: filter.q || undefined,
    }),
    getWorkspaceMembers(session.workspaceId),
  ]);
  if (!workspace) redirect("/signin");

  return (
    <CrmScreen
      workspaceName={workspace.name}
      summary={summary}
      leads={filter.sort === "fit" ? sortByFit(leads) : leads}
      filter={filter}
      members={members.map((m) => ({ userId: m.user.id, name: m.user.name, email: m.user.email }))}
      currentUserId={session.userId}
      openNewLead={sp.new === "1"}
    />
  );
}
