import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { getAgreement } from "@/lib/agreements/service";
import { canManageAgreement, parseClauses, type AgreementStatus, type MergeValues } from "@/lib/agreements/logic";
import { proposalLabel } from "@/lib/proposals/logic";
import { AgreementScreen } from "@/components/crm/agreement-screen";

export const metadata: Metadata = { title: "Agreement" };

export default async function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const { id } = await params;
  const a = await getAgreement(session.workspaceId, id);
  if (!a) notFound();
  const parsed = parseClauses(a.clauses);
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  return (
    <AgreementScreen
      agreement={{
        id: a.id,
        number: a.number,
        status: a.status as AgreementStatus,
        templateName: a.templateName,
        templateVersion: a.templateVersion,
        clauses: parsed.ok ? parsed.clauses : [],
        values: (a.mergeValues ?? {}) as MergeValues,
        effectiveDate: iso(a.effectiveDate),
        startDate: iso(a.startDate),
        sentAt: a.sentAt?.toISOString() ?? null,
        signedAt: a.signedAt?.toISOString() ?? null,
        signedNote: a.signedNote,
        cancelReason: a.cancelReason,
        creatorName: a.creator?.name ?? null,
        proposal: a.proposal ? { id: a.proposal.id, label: proposalLabel(a.proposal.number, a.proposal.version) } : null,
        lead: { id: a.lead.id, company: a.lead.company, stage: a.lead.stage },
        copy: a.signedCopy?.complete ? { fileName: a.signedCopy.fileName, mimeType: a.signedCopy.mimeType, size: a.signedCopy.size } : null,
      }}
      canManage={canManageAgreement({ userId: session.userId, role: session.role }, a, a.lead)}
    />
  );
}
