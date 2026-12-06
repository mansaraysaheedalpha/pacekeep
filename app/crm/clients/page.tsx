import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { listClients } from "@/lib/clients/service";
import { listInvoices } from "@/lib/invoices/service";
import { monthlyUsage, mrrByCurrency, priceOn, withinDays } from "@/lib/clients/logic";
import { todayUtc } from "@/lib/date";
import { ClientsScreen } from "@/components/crm/clients-screen";

export const metadata: Metadata = { title: "Clients" };

export default async function ClientsPage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const today = todayUtc();
  const [clients, invoices] = await Promise.all([listClients(session.workspaceId), listInvoices(session.workspaceId, { take: 50 })]);
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  const plans = clients.flatMap((c) => c.carePlans);
  return (
    <ClientsScreen
      canGenerate
      mrr={mrrByCurrency(plans, today)}
      clients={clients.map((c) => ({
        id: c.id,
        company: c.lead.company,
        status: c.status,
        plans: c.carePlans.filter((p) => p.status === "active").map((p) => {
          const u = monthlyUsage(p.requests, p.updatesPerMonth, today);
          return {
            id: p.id, name: p.name, currency: p.currency, price: priceOn(p, today), renewsOn: iso(p.renewsOn)!,
            foundingEndsOn: p.foundingRate ? iso(p.foundingEndsOn) : null, regularPrice: p.regularPrice,
            renewSoon: withinDays(p.renewsOn, today, 60), foundingSoon: p.foundingRate && withinDays(p.foundingEndsOn, today, 60),
            used: u.used, allowance: u.allowance,
          };
        }),
      }))}
      invoices={invoices.filter((i) => i.kind === "care").slice(0, 20).map((i) => ({
        id: i.id, number: i.number, kind: i.kind, currency: i.currency, total: i.total, balance: i.balance, dueOn: iso(i.dueOn)!, state: i.state, company: i.lead.company,
      }))}
    />
  );
}
