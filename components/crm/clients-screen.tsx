"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CalendarClock, Handshake } from "lucide-react";

import { Button } from "@/components/ui/button";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { generateCareInvoicesAction } from "@/app/_actions/invoices-clients";
import { formatMoney } from "@/lib/crm/constants";
import { cn } from "@/lib/utils";
import { InvoiceList, type InvoiceSummary } from "./invoices-section";

type Plan = {
  id: string;
  name: string;
  currency: string;
  price: number;
  renewsOn: string;
  foundingEndsOn: string | null;
  regularPrice: number | null;
  renewSoon: boolean;
  foundingSoon: boolean;
  used: number;
  allowance: number;
};
type Row = { id: string; company: string; status: string; plans: Plan[] };

export function ClientsScreen({
  clients,
  mrr,
  invoices,
  canGenerate,
}: {
  clients: Row[];
  mrr: { currency: string; total: number }[];
  invoices: (InvoiceSummary & { company: string })[];
  canGenerate: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function generate() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await generateCareInvoicesAction();
      if (!r.ok) return showToast({ kind: "error", message: r.error });
      showToast({ kind: "success", message: r.data.created ? `Created ${r.data.created} draft care invoice${r.data.created === 1 ? "" : "s"}.` : "This month's care invoices are already there." });
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  const active = clients.filter((c) => c.status === "active");
  const others = clients.filter((c) => c.status !== "active");

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-32">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href="/crm" aria-label="Back to sales" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-lg font-semibold text-gray-900">Clients</h1>
      </header>

      <section className="mx-5 mt-4 rounded-xl border border-gray-200 bg-white px-4 py-3">
        <div className="text-xs text-gray-500">Monthly recurring revenue</div>
        <div className="text-lg font-semibold tabular-nums">{mrr.length ? mrr.map((m) => `${m.currency} ${formatMoney(m.total)}`).join(" + ") : "None yet"}</div>
        {canGenerate ? (
          <Button size="sm" variant="secondary" className="mt-2" disabled={busy} onClick={() => void generate()}>
            {busy ? "Working…" : "Generate this month's care invoices"}
          </Button>
        ) : null}
      </section>

      <section className="mx-5 mt-5">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Active clients</h2>
        {active.length === 0 ? <p className="text-sm text-gray-500">No clients yet. Open a won lead and tap Set up client.</p> : <ClientRows rows={active} />}
      </section>
      {others.length ? (
        <section className="mx-5 mt-5">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Paused or ended</h2>
          <ClientRows rows={others} />
        </section>
      ) : null}
      {invoices.length ? (
        <section className="mx-5 mt-5">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Recent care invoices</h2>
          <InvoiceList invoices={invoices} showCompany />
        </section>
      ) : null}
    </main>
  );
}

function ClientRows({ rows }: { rows: Row[] }) {
  return (
    <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
      {rows.map((c) => (
        <li key={c.id}>
          <Link href={`/crm/clients/${c.id}`} className="block px-4 py-2.5 hover:bg-gray-50">
            <span className="flex items-center gap-2 text-sm font-medium text-gray-900">
              <Handshake className="h-4 w-4 text-gray-400" /> {c.company}
            </span>
            {c.plans.length === 0 ? <span className="block text-xs text-gray-500">No active care plan</span> : null}
            {c.plans.map((p) => (
              <span key={p.id} className="mt-0.5 block text-xs text-gray-600">
                {p.name} · {p.currency} {formatMoney(p.price)}/mo · {p.used} of {p.allowance} updates
                {p.renewSoon ? <Flag>Renews {p.renewsOn}</Flag> : null}
                {p.foundingSoon && p.foundingEndsOn ? (
                  <Flag>Founding rate ends {p.foundingEndsOn}{p.regularPrice != null ? ` → ${formatMoney(p.regularPrice)}` : ""}</Flag>
                ) : null}
              </span>
            ))}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Flag({ children }: { children: React.ReactNode }) {
  return (
    <span className={cn("ml-1 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-amber-700")}>
      <CalendarClock className="h-3 w-3" /> {children}
    </span>
  );
}
