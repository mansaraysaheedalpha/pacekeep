import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { getInvoice } from "@/lib/invoices/service";
import { canIssueInvoice } from "@/lib/invoices/logic";
import { type PaymentMethod } from "@/lib/payments/logic";
import { InvoiceScreen } from "@/components/crm/invoice-screen";

export const metadata: Metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const { id } = await params;
  const inv = await getInvoice(session.workspaceId, id);
  if (!inv) notFound();
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  return (
    <InvoiceScreen
      canIssue={canIssueInvoice(session, inv.lead)}
      invoice={{
        id: inv.id, number: inv.number, kind: inv.kind, status: inv.status, state: inv.state, currency: inv.currency,
        issuedOn: iso(inv.issuedOn)!, dueOn: iso(inv.dueOn)!, periodStart: iso(inv.periodStart), periodEnd: iso(inv.periodEnd), notes: inv.notes,
        total: inv.total, paid: inv.paid, balance: inv.balance, clientId: inv.clientId,
        lines: inv.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice })),
        payments: inv.payments.map((p) => ({ id: p.id, amount: p.amount, currency: p.currency, receivedOn: iso(p.receivedOn)!, method: p.method as PaymentMethod, reference: p.reference })),
        lead: { id: inv.lead.id, company: inv.lead.company },
      }}
    />
  );
}
