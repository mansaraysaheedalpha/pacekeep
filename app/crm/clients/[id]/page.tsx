import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { getClient } from "@/lib/clients/service";
import { listInvoices } from "@/lib/invoices/service";
import { canEditPlanPrice, monthlyUsage, priceOn } from "@/lib/clients/logic";
import { todayUtc } from "@/lib/date";
import { workspaceCurrency } from "@/lib/workspace-currency-service";
import { ClientScreen } from "@/components/crm/client-screen";

export const metadata: Metadata = { title: "Client" };

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const { id } = await params;
  const c = await getClient(session.workspaceId, id);
  if (!c) notFound();
  const [invoices, currency] = await Promise.all([
    listInvoices(session.workspaceId, { clientOrLead: { clientId: id, leadId: c.lead.id } }),
    workspaceCurrency(session.workspaceId),
  ]);
  const today = todayUtc();
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const monthStart = iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)));
  return (
    <ClientScreen
      defaultCurrency={currency}
      today={iso(today)}
      canPrice={canEditPlanPrice(session, c.lead)}
      client={{ id: c.id, status: c.status, startedOn: iso(c.startedOn), notes: c.notes, lead: { id: c.lead.id, company: c.lead.company } }}
      plans={c.carePlans.map((p) => {
        const u = monthlyUsage(p.requests, p.updatesPerMonth, today);
        return {
          form: {
            id: p.id, packageId: p.packageId, agreementId: p.agreementId, name: p.name, currency: p.currency, monthlyPrice: String(p.monthlyPrice),
            startedOn: iso(p.startedOn), renewsOn: iso(p.renewsOn), foundingRate: p.foundingRate, foundingEndsOn: iso(p.foundingEndsOn),
            regularPrice: p.regularPrice != null ? String(p.regularPrice) : "", updatesPerMonth: String(p.updatesPerMonth), status: p.status,
          },
          priceNow: priceOn(p, today),
          used: u.used,
          atLimit: u.atLimit,
          thisMonth: p.requests
            .filter((r) => iso(r.requestedOn) >= monthStart)
            .map((r, i, all) => ({ id: r.id, requestedOn: iso(r.requestedOn), description: r.description, status: r.status, over: all.length - i > p.updatesPerMonth })),
        };
      })}
      invoices={invoices.map((i) => ({ id: i.id, number: i.number, kind: i.kind, currency: i.currency, total: i.total, balance: i.balance, dueOn: iso(i.dueOn), state: i.state }))}
    />
  );
}
