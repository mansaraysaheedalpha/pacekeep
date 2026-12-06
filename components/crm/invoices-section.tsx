"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Receipt } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { createDealInvoiceAction, createInvoiceAction } from "@/app/_actions/invoices-clients";
import { formatMoney } from "@/lib/crm/constants";
import { INVOICE_CURRENCIES, invoiceLabel, PAY_STATE_LABEL, PAY_STATE_STYLE, type PayState } from "@/lib/invoices/logic";
import { cn } from "@/lib/utils";

export type InvoiceSummary = {
  id: string;
  number: number;
  kind: string;
  currency: string;
  total: number;
  balance: number;
  dueOn: string; // YYYY-MM-DD
  state: PayState;
};

export function InvoiceList({ invoices, showCompany }: { invoices: (InvoiceSummary & { company?: string })[]; showCompany?: boolean }) {
  return (
    <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
      {invoices.map((i) => (
        <li key={i.id}>
          <Link href={`/crm/invoices/${i.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50">
            <Receipt className="h-4 w-4 text-gray-400" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-gray-900">
                {invoiceLabel(i.number)}
                {showCompany && i.company ? <span className="ml-1 font-normal text-gray-500">· {i.company}</span> : null}
              </span>
              <span className="block text-xs text-gray-500">
                {i.state === "draft" ? "Not issued yet · " : ""}Due {i.dueOn}
                {i.balance > 0 && i.balance !== i.total ? ` · ${i.currency} ${formatMoney(i.balance)} left` : ""}
              </span>
            </span>
            <span className="text-sm tabular-nums text-gray-700">{i.currency} {formatMoney(i.total)}</span>
            <span className={cn("rounded-full px-2 py-0.5 text-xs", PAY_STATE_STYLE[i.state])}>{PAY_STATE_LABEL[i.state]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function InvoicesSection({
  leadId,
  invoices,
  hasDeal,
  defaultCurrency = "USD",
}: {
  leadId: string;
  invoices: InvoiceSummary[];
  hasDeal: boolean; // accepted proposal or signed agreement
  defaultCurrency?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ currency: defaultCurrency, description: "", amount: "", dueOn: "" });

  async function run(fn: () => Promise<{ ok: true; data: { id: string } } | { ok: false; error: string }>) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fn();
      if (!r.ok) return showToast({ kind: "error", message: r.error });
      showToast({ kind: "success", message: "Draft invoice created." });
      router.push(`/crm/invoices/${r.data.id}`);
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-5 px-5">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Invoices</h2>
        <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-1 text-sm font-medium text-[#2E7D45]">
          <Plus className="h-4 w-4" /> New invoice
        </button>
      </div>
      {hasDeal ? (
        <div className="mb-2 flex gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void run(() => createDealInvoiceAction(leadId, "deposit"))}>Deposit invoice</Button>
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void run(() => createDealInvoiceAction(leadId, "balance"))}>Balance invoice</Button>
        </div>
      ) : null}
      {invoices.length === 0 ? <p className="text-sm text-gray-500">No invoices yet.</p> : <InvoiceList invoices={invoices} />}

      <Sheet open={open} onClose={() => setOpen(false)} title="New invoice">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() =>
              createInvoiceAction({
                leadId, kind: "other", currency: form.currency, dueOn: form.dueOn || null,
                lines: [{ description: form.description, quantity: 1, unitPrice: form.amount }],
              }),
            );
          }}
        >
          <div>
            <Label htmlFor="inv-desc">What for</Label>
            <Input id="inv-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="mt-1" required />
          </div>
          <div className="grid grid-cols-[6rem_1fr] gap-2">
            <div>
              <Label htmlFor="inv-cur">Currency</Label>
              <select id="inv-cur" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-2 text-sm">
                {INVOICE_CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="inv-amt">Amount</Label>
              <Input id="inv-amt" inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="mt-1" required />
            </div>
          </div>
          <div>
            <Label htmlFor="inv-due">Due date (optional, default 14 days)</Label>
            <Input id="inv-due" type="date" value={form.dueOn} onChange={(e) => setForm({ ...form, dueOn: e.target.value })} className="mt-1" />
          </div>
          <p className="text-xs text-gray-500">It starts as a draft. You can add more lines before issuing it.</p>
          <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : "Create draft"}</Button>
        </form>
      </Sheet>
    </section>
  );
}
