import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { getLeadById } from "@/lib/db/queries/leads";
import { getWorkspaceMembers } from "@/lib/db/queries/targets";
import { LeadDetailScreen } from "@/components/crm/lead-detail-screen";

export const metadata: Metadata = { title: "Lead" };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const { id } = await params;

  const [lead, members] = await Promise.all([
    getLeadById(session.workspaceId, id),
    getWorkspaceMembers(session.workspaceId),
  ]);
  if (!lead) notFound();

  const canDelete =
    session.role === "admin" ||
    lead.ownerId === session.userId ||
    lead.createdBy === session.userId;

  return (
    <LeadDetailScreen
      lead={{
        id: lead.id,
        company: lead.company,
        contactName: lead.contactName,
        phone: lead.phone,
        email: lead.email,
        industry: lead.industry,
        source: lead.source,
        stage: lead.stage,
        value: lead.value,
        owner: lead.owner,
        nextFollowUpOn: lead.nextFollowUpOn ? lead.nextFollowUpOn.toISOString() : null,
        notes: lead.notes,
        lostReason: lead.lostReason,
        createdBy: lead.createdBy,
      }}
      activity={lead.activity.map((a) => ({
        id: a.id,
        kind: a.kind,
        body: a.body,
        userName: a.user?.name ?? null,
        payload:
          a.payload && typeof a.payload === "object" && !Array.isArray(a.payload)
            ? (a.payload as Record<string, unknown>)
            : null,
        createdAt: a.createdAt.toISOString(),
      }))}
      members={members.map((m) => ({ userId: m.user.id, name: m.user.name, email: m.user.email }))}
      canDelete={canDelete}
    />
  );
}
