import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { quoteTotals } from "@/lib/crm/quotes";
import { proposalLabel, proposalTotals, type ProposalStatus } from "@/lib/proposals/logic";
import type { AgreementStatus } from "@/lib/agreements/logic";
import { getLeadById } from "@/lib/db/queries/leads";
import { getWorkspaceMembers } from "@/lib/db/queries/targets";
import { LeadDetailScreen } from "@/components/crm/lead-detail-screen";
import { listContacts } from "@/lib/contacts/service";
import { listPayments } from "@/lib/payments/service";
import { canDeletePayment, type PaymentMethod } from "@/lib/payments/logic";
import type { Influence } from "@/lib/contacts/logic";
import { getQualification } from "@/lib/coach/service";

export const metadata: Metadata = { title: "Lead" };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const { id } = await params;

  const [lead, members, quotes, teams, me, workspace, proposals, agreements, contacts, payments, qualification] = await Promise.all([
    getLeadById(session.workspaceId, id),
    getWorkspaceMembers(session.workspaceId),
    prisma.quote.findMany({
      where: { leadId: id, workspaceId: session.workspaceId },
      orderBy: { createdAt: "desc" },
      include: { items: true },
    }),
    prisma.team.findMany({
      where: { workspaceId: session.workspaceId, archivedAt: null },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    }),
    prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } }),
    prisma.workspace.findUnique({ where: { id: session.workspaceId }, select: { name: true } }),
    prisma.proposal.findMany({
      where: { leadId: id, workspaceId: session.workspaceId },
      orderBy: [{ number: "desc" }, { version: "desc" }],
      include: { items: { select: { billing: true, quantity: true, unitPrice: true } } },
    }),
    prisma.agreement.findMany({
      where: { leadId: id, workspaceId: session.workspaceId },
      orderBy: { number: "desc" },
      select: { id: true, number: true, status: true, proposal: { select: { number: true, version: true } }, signedCopy: { select: { complete: true } } },
    }),
    listContacts(session.workspaceId, id),
    listPayments(session.workspaceId, id),
    getQualification(session.workspaceId, id),
  ]);
  if (!lead) notFound();
  const project = lead.projectTargetId
    ? await prisma.target.findFirst({
        where: { id: lead.projectTargetId, workspaceId: session.workspaceId },
        select: { id: true, title: true },
      })
    : null;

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
        nextAction: lead.nextAction,
        project,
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
      quotes={quotes.map((q) => ({
        id: q.id,
        number: q.number,
        status: q.status,
        currency: q.currency,
        total: quoteTotals(q.items, q.discount, q.taxPercent).total,
        createdAt: q.createdAt.toISOString(),
      }))}
      proposals={proposals.map((p) => ({
        id: p.id,
        number: p.number,
        version: p.version,
        status: p.status as ProposalStatus,
        currency: p.currency,
        ...proposalTotals(p.items),
      }))}
      agreements={agreements.map((a) => ({
        id: a.id,
        number: a.number,
        status: a.status as AgreementStatus,
        proposalLabel: a.proposal ? proposalLabel(a.proposal.number, a.proposal.version) : null,
        hasCopy: Boolean(a.signedCopy?.complete),
      }))}
      contacts={contacts.map((c) => ({
        id: c.id,
        name: c.name,
        role: c.role,
        phone: c.phone,
        email: c.email,
        isDecisionMaker: c.isDecisionMaker,
        influence: c.influence as Influence | null,
        notes: c.notes,
        isPrimary: c.isPrimary,
      }))}
      payments={payments.map((p) => ({
        id: p.id,
        amount: p.amount,
        currency: p.currency,
        receivedOn: p.receivedOn.toISOString().slice(0, 10),
        method: p.method as PaymentMethod,
        reference: p.reference,
        note: p.note,
        recorderName: p.recorder?.name ?? null,
        canDelete: canDeletePayment(session, p, lead),
      }))}
      teams={teams}
      qualification={qualification}
      templateContext={{
        contactFirstName: lead.contactName ? lead.contactName.trim().split(/\s+/)[0] : null,
        company: lead.company,
        senderName: me?.name ?? "",
        businessName: workspace?.name ?? "",
      }}
    />
  );
}
