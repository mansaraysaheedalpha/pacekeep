"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Banknote, FileDown, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import {
  deleteInvoiceAction, recordInvoicePaymentAction, setInvoiceStatusAction, updateInvoiceAction,
} from "@/app/_actions/invoices-clients";
import { formatMoney } from "@/lib/crm/constants";
import { INVOICE_KIND_LABEL, invoiceLabel, invoiceTotal, PAY_STATE_LABEL, PAY_STATE_STYLE, type InvoiceKind, type PayState } from "@/lib/invoices/logic";
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS, type PaymentMethod } from "@/lib/payments/logic";
import { cn } from "@/lib/utils";

type Line = { description: string; quantity: number | string; unitPrice: number | string };
type Invoice = {
  id: string;
  number: number;
  kind: string;
  status: string;
  state: PayState;
  currency: string;
  issuedOn: string;
  dueOn: string;
  periodStart: string | null;
  periodEnd: string | null;
  notes: string | null;
  total: number;
  paid: number;
  balance: number;
  clientId: string | null;
  lines: { description: string; quantity: number; unitPrice: number }[];
  payments: { id: string; amount: number; currency: string; receivedOn: string; method: PaymentMethod; reference: string | null }[];
  lead: { id: string; company: string };
};

type R = { ok: true } | { ok: false; error: string };
const todayIso = () => new Date().toISOString().slice(0, 10);

export function InvoiceScreen({ invoice: inv, canIssue }: { invoice: Invoice; canIssue: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [lines, setLines] = useState<Line[]>(inv.lines);
  const [dueOn, setDueOn] = useState(inv.dueOn);
  const [notes, setNotes] = useState(inv.notes ?? "");
  const [paying, setPaying] = useState(false);
  const [pay, setPay] = useState({ amount: String(inv.balance), receivedOn: todayIso(), method: "" as PaymentMethod | "", reference: "" });
  const [confirm, setConfirm] = useState<"void" | "delete" | null>(null);
  const draft = inv.status === "draft";
  const num = (v: number | string) => Number(String(v).replace(/[,\s]/g, "")) || 0;

  async function run(fn: () => Promise<R>, ok: string, after?: () => void) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fn();
      if (!r.ok) return showToast({ kind: "error", message: r.error });
      showToast({ kind: "success", message: ok });
      setEditing(false);
      setPaying(false);
      setConfirm(null);
      if (after) after();
      else router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-32">
      <header className="flex items-center gap-2 px-5 pt-4">
        <Link href={`/crm/${inv.lead.id}`} className="rounded-md p-1 text-gray-500 hover:bg-gray-100" aria-label="Back to lead">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold text-gray-900">{invoiceLabel(inv.number)}</h1>
          <p className="truncate text-sm text-gray-500">{INVOICE_KIND_LABEL[inv.kind as InvoiceKind] ?? "Invoice"} · {inv.lead.company}</p>
        </div>
        <span className={cn("rounded-full px-2 py-0.5 text-xs", PAY_STATE_STYLE[inv.state])}>{PAY_STATE_LABEL[inv.state]}</span>
      </header>

      <section className="mx-5 mt-4 grid grid-cols-3 gap-2 text-sm">
        <div className="rounded-xl border border-gray-200 bg-white px-3 py-2"><div className="text-xs text-gray-500">Total</div><div className="font-semibold tabular-nums">{inv.currency} {formatMoney(inv.total)}</div></div>
        <div className="rounded-xl border border-gray-200 bg-white px-3 py-2"><div className="text-xs text-gray-500">Paid</div><div className="font-semibold tabular-nums">{formatMoney(inv.paid)}</div></div>
        <div className="rounded-xl border border-gray-200 bg-white px-3 py-2"><div className="text-xs text-gray-500">Balance due</div><div className={cn("font-semibold tabular-nums", inv.state === "overdue" && "text-rose-700")}>{formatMoney(inv.balance)}</div></div>
      </section>
      <p className="mx-5 mt-2 text-xs text-gray-500">
        {inv.state === "draft" ? "Not issued yet" : `Issued ${inv.issuedOn}`} · Due {inv.dueOn}
        {inv.periodStart ? ` · Period ${inv.periodStart} to ${inv.periodEnd}` : ""}
      </p>

      <div className="mx-5 mt-3 flex flex-wrap gap-2">
        <a href={`/api/crm/invoices/${inv.id}/pdf`} target="_blank" rel="noreferrer" className="flex h-9 items-center gap-1 rounded-md border border-gray-200 bg-white px-3 text-sm text-gray-700">
          <FileDown className="h-4 w-4" /> PDF
        </a>
        {draft ? <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Edit</Button> : null}
        {draft && canIssue ? <Button size="sm" disabled={busy} onClick={() => void run(() => setInvoiceStatusAction(inv.id, "issued"), "Invoice issued.")}>Issue</Button> : null}
        {inv.status === "issued" && inv.balance > 0 ? <Button size="sm" onClick={() => setPaying(true)}>Record payment</Button> : null}
        {inv.status === "issued" && canIssue && inv.payments.length === 0 ? <Button size="sm" variant="ghost" onClick={() => setConfirm("void")}>Void</Button> : null}
        {draft ? <Button size="sm" variant="ghost" onClick={() => setConfirm("delete")}><Trash2 className="h-4 w-4" /></Button> : null}
        {inv.clientId ? <Link href={`/crm/clients/${inv.clientId}`} className="flex h-9 items-center px-2 text-sm text-[#2E7D45]">Client</Link> : null}
      </div>
      {draft && !canIssue ? <p className="mx-5 mt-2 text-xs text-gray-500">An admin or the lead's owner issues this invoice.</p> : null}
      {confirm ? (
        <div className="mx-5 mt-3 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm">
          <span className="flex-1">{confirm === "void" ? "Void this invoice? It stays on record but won't count as owed." : "Delete this draft?"}</span>
          <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>Keep</Button>
          <Button
            size="sm"
            className="bg-red-600 hover:bg-red-700"
            disabled={busy}
            onClick={() =>
              confirm === "void"
                ? void run(() => setInvoiceStatusAction(inv.id, "void"), "Invoice voided.")
                : void run(() => deleteInvoiceAction(inv.id), "Draft deleted.", () => router.push(`/crm/${inv.lead.id}`))
            }
          >
            {confirm === "void" ? "Void" : "Delete"}
          </Button>
        </div>
      ) : null}

      <section className="mx-5 mt-4">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Lines</h2>
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {inv.lines.map((l, i) => (
            <li key={i} className="flex items-start gap-3 px-4 py-2.5 text-sm">
              <span className="flex-1 text-gray-900">{l.description}{l.quantity > 1 ? <span className="text-gray-500"> × {l.quantity}</span> : null}</span>
              <span className="tabular-nums text-gray-700">{formatMoney(l.quantity * l.unitPrice)}</span>
            </li>
          ))}
        </ul>
        {inv.notes ? <p className="mt-2 whitespace-pre-line text-sm text-gray-600">{inv.notes}</p> : null}
      </section>

      <section className="mx-5 mt-5">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Payments</h2>
        {inv.payments.length === 0 ? (
          <p className="text-sm text-gray-500">No payments against this invoice yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {inv.payments.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <Banknote className="h-4 w-4 text-gray-400" />
                <span className="flex-1">{PAYMENT_METHOD_LABEL[p.method]} · {p.receivedOn}{p.reference ? ` · ${p.reference}` : ""}</span>
                <span className="tabular-nums">{p.currency} {formatMoney(p.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Sheet open={editing} onClose={() => setEditing(false)} title="Edit draft">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => updateInvoiceAction(inv.id, { lines, dueOn, notes }), "Saved.");
          }}
        >
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_3.5rem_6rem_auto] items-end gap-2">
              <div>
                <Label htmlFor={`l${i}d`}>Description</Label>
                <Input id={`l${i}d`} value={l.description} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} className="mt-1" />
              </div>
              <div>
                <Label htmlFor={`l${i}q`}>Qty</Label>
                <Input id={`l${i}q`} inputMode="numeric" value={String(l.quantity)} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} className="mt-1" />
              </div>
              <div>
                <Label htmlFor={`l${i}p`}>Price</Label>
                <Input id={`l${i}p`} inputMode="numeric" value={String(l.unitPrice)} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, unitPrice: e.target.value } : x)))} className="mt-1" />
              </div>
              <button type="button" aria-label="Remove line" className="mb-3 text-gray-400" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <button type="button" className="flex items-center gap-1 text-sm text-[#2E7D45]" onClick={() => setLines([...lines, { description: "", quantity: 1, unitPrice: "" }])}>
            <Plus className="h-4 w-4" /> Add line
          </button>
          <p className="text-sm">Total: <span className="font-semibold tabular-nums">{inv.currency} {formatMoney(invoiceTotal(lines.map((l) => ({ quantity: num(l.quantity), unitPrice: num(l.unitPrice) }))))}</span></p>
          <div>
            <Label htmlFor="inv-due">Due date</Label>
            <Input id="inv-due" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="inv-notes">Notes on the invoice</Label>
            <textarea id="inv-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className="mt-1 w-full rounded-md border border-gray-300 p-2 text-sm" />
          </div>
          <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
        </form>
      </Sheet>

      <Sheet open={paying} onClose={() => setPaying(false)} title="Record payment">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              () => recordInvoicePaymentAction(inv.lead.id, inv.id, { ...pay, currency: inv.currency, method: pay.method || null }),
              "Payment recorded.",
            );
          }}
        >
          <div>
            <Label htmlFor="pay-amt">Amount received ({inv.currency})</Label>
            <Input id="pay-amt" inputMode="numeric" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} className="mt-1" required />
          </div>
          <div>
            <Label htmlFor="pay-date">Date received</Label>
            <Input id="pay-date" type="date" max={todayIso()} value={pay.receivedOn} onChange={(e) => setPay({ ...pay, receivedOn: e.target.value })} className="mt-1" required />
          </div>
          <div className="flex flex-wrap gap-2">
            {PAYMENT_METHODS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={pay.method === m}
                onClick={() => setPay({ ...pay, method: m })}
                className={cn("rounded-full border px-3 py-1 text-sm", pay.method === m ? "border-[#2E7D45] bg-[#2E7D45]/10 text-[#2E7D45]" : "border-gray-200 text-gray-700")}
              >
                {PAYMENT_METHOD_LABEL[m]}
              </button>
            ))}
          </div>
          <div>
            <Label htmlFor="pay-ref">Reference (optional)</Label>
            <Input id="pay-ref" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} className="mt-1" />
          </div>
          <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
        </form>
      </Sheet>
    </main>
  );
}
