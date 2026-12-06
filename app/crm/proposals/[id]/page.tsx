import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getProposal } from "@/lib/proposals/service";
import { publishedTemplates } from "@/lib/agreements/service";
import { canApproveDiscount, canManageProposal, offerUsage, shareState, type ProposalStatus, type Sections } from "@/lib/proposals/logic";
import { ProposalScreen } from "@/components/crm/proposal-screen";

export const metadata: Metadata = { title: "Proposal" };

export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const { id } = await params;
  const p = await getProposal(session.workspaceId, id);
  if (!p) notFound();

  const [versions, packages, admins, accepted, templates, agreements] = await Promise.all([
    prisma.proposal.findMany({
      where: { workspaceId: session.workspaceId, number: p.number },
      orderBy: { version: "asc" },
      select: { id: true, version: true, status: true },
    }),
    prisma.servicePackage.findMany({
      where: { workspaceId: session.workspaceId, archivedAt: null },
      orderBy: { name: "asc" },
      select: {
        id: true, name: true, description: true, price: true, unit: true, currency: true, billing: true,
        priceIsFrom: true, offerGroup: true, offerLimit: true, regularPrice: true, regularAfterMonths: true,
      },
    }),
    prisma.workspaceMember.count({ where: { workspaceId: session.workspaceId, role: "admin" } }),
    prisma.proposalItem.findMany({
      where: { offerGroup: { not: null }, proposal: { workspaceId: session.workspaceId, status: "accepted" } },
      select: { proposalId: true, offerGroup: true },
    }),
    p.status === "accepted" ? publishedTemplates(session.workspaceId) : Promise.resolve([]),
    prisma.agreement.findMany({
      where: { workspaceId: session.workspaceId, proposalId: p.id },
      orderBy: { number: "desc" },
      select: { id: true, number: true, status: true },
    }),
  ]);
  const actor = { userId: session.userId, role: session.role };

  return (
    <ProposalScreen
      proposal={{
        id: p.id,
        number: p.number,
        version: p.version,
        status: p.status as ProposalStatus,
        currency: p.currency,
        validUntil: p.validUntil ? p.validUntil.toISOString().slice(0, 10) : null,
        sections: (p.sections ?? {}) as Sections,
        sentAt: p.sentAt?.toISOString() ?? null,
        declineReason: p.declineReason,
        creatorName: p.creator?.name ?? null,
        shareToken: p.shareToken,
        shareEnabled: p.shareEnabled,
        shareState: shareState(p),
        lead: { id: p.lead.id, company: p.lead.company, stage: p.lead.stage },
        items: p.items.map((i) => ({
          id: i.id, name: i.name, description: i.description, billing: i.billing, unit: i.unit, quantity: i.quantity,
          listPrice: i.listPrice, packageCurrency: i.packageCurrency, rate: i.rate, priceIsFrom: i.priceIsFrom,
          offerGroup: i.offerGroup, unitPrice: i.unitPrice, adjustReason: i.adjustReason, approval: i.approval,
        })),
      }}
      versions={versions}
      packages={packages}
      offers={offerUsage(packages, accepted, p.id)}
      canManage={canManageProposal(actor, p, p.lead)}
      canApprove={canApproveDiscount(actor, p, admins)}
      templates={templates}
      agreements={agreements}
    />
  );
}
