"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banknote, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { deletePaymentAction, recordPaymentAction, updatePaymentAction } from "@/app/_actions/contacts-payments";
import { formatMoney } from "@/lib/crm/constants";
import { balanceDue, PAYMENT_CURRENCIES, PAYMENT_METHOD_LABEL, PAYMENT_METHODS, totalsByCurrency, type PaymentMethod } from "@/lib/payments/logic";
import { cn } from "@/lib/utils";

export type ClientPayment = {
  id: string;
  amount: number;
  currency: string;
  receivedOn: string; // YYYY-MM-DD
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  recorderName: string | null;
  canDelete: boolean;
};

type Form = { amount: string; currency: string; receivedOn: string; method: PaymentMethod | ""; reference: string; note: string };
const today = () => new Date().toISOString().slice(0, 10);

export function PaymentsSection({
  leadId,
  payments,
  dealValue,
  defaultCurrency = "SLE",
}: {
  leadId: string;
  payments: ClientPayment[];
  dealValue: number | null;
  defaultCurrency?: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<ClientPayment | "new" | null>(null);
  const [form, setForm] = useState<Form>({ amount: "", currency: defaultCurrency, receivedOn: today(), method: "", reference: "", note: "" });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const totals = totalsByCurrency(payments);
  const main = totals[0];
  const due = main && totals.length === 1 ? balanceDue(dealValue, main.total) : null;

  function open(p: ClientPayment | "new") {
    setEditing(p);
    setConfirmDelete(false);
    setForm(
      p === "new"
        ? { amount: "", currency: main?.currency ?? defaultCurrency, receivedOn: today(), method: "", reference: "", note: "" }
        : { amount: String(p.amount), currency: p.currency, receivedOn: p.receivedOn, method: p.method, reference: p.reference ?? "", note: p.note ?? "" },
    );
  }

  async function run(fn: () => Promise<{ ok: boolean; error?: string }>, success: string) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fn();
      if (!res.ok) return showToast({ kind: "error", message: res.error ?? "Something went wrong." });
      showToast({ kind: "success", message: success });
      setEditing(null);
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const current = editing && editing !== "new" ? editing : null;

  return (
    <section className="mt-5 px-5">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Payments</h2>
        <button type="button" onClick={() => open("new")} className="flex items-center gap-1 text-sm font-medium text-[#2E7D45]">
          <Plus className="h-4 w-4" /> Record payment
        </button>
      </div>
      {payments.length === 0 ? (
        <p className="text-sm text-gray-500">No payments recorded yet.</p>
      ) : (
        <div className="rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-100 px-4 py-2.5 text-sm">
            <p className="text-gray-900">
              Received:{" "}
              <span className="font-semibold tabular-nums">{totals.map((t) => `${t.currency} ${formatMoney(t.total)}`).join(" + ")}</span>
              {dealValue ? <span className="text-gray-500"> of {formatMoney(dealValue)} deal value</span> : null}
            </p>
            {due !== null ? <p className="text-xs text-gray-500">{due === 0 ? "Fully paid." : `${main.currency} ${formatMoney(due)} still to collect.`}</p> : null}
          </div>
          <ul className="divide-y divide-gray-100">
            {payments.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => open(p)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-50">
                  <Banknote className="h-4 w-4 text-gray-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-gray-900">{PAYMENT_METHOD_LABEL[p.method]} · {p.receivedOn}</span>
                    {p.reference || p.recorderName ? <span className="block truncate text-xs text-gray-500">{[p.reference, p.recorderName].filter(Boolean).join(" · ")}</span> : null}
                  </span>
                  <span className="text-sm tabular-nums text-gray-700">{p.currency} {formatMoney(p.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={current ? "Edit payment" : "Record payment"}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const input = { ...form, method: form.method || null };
            void run(() => (current ? updatePaymentAction(current.id, input) : recordPaymentAction(leadId, input)), current ? "Saved." : "Payment recorded.");
          }}
        >
          <div className="grid grid-cols-[6rem_1fr] gap-2">
            <div>
              <Label htmlFor="pay-currency">Currency</Label>
              <select id="pay-currency" value={form.currency} onChange={(e) => set("currency", e.target.value)} className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-2 text-sm">
                {PAYMENT_CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="pay-amount">Amount received</Label>
              <Input id="pay-amount" inputMode="numeric" value={form.amount} onChange={(e) => set("amount", e.target.value)} className="mt-1" required />
            </div>
          </div>
          <div>
            <Label htmlFor="pay-date">Date received</Label>
            <Input id="pay-date" type="date" value={form.receivedOn} max={today()} onChange={(e) => set("receivedOn", e.target.value)} className="mt-1" required />
          </div>
          <div>
            <p className="text-sm font-medium text-gray-700">How was it paid?</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={form.method === m}
                  onClick={() => set("method", m)}
                  className={cn("rounded-full border px-3 py-1 text-sm", form.method === m ? "border-[#2E7D45] bg-[#2E7D45]/10 text-[#2E7D45]" : "border-gray-200 text-gray-700")}
                >
                  {PAYMENT_METHOD_LABEL[m]}
                </button>
              ))}
            </div>
          </div>
          <div>
            <Label htmlFor="pay-ref">Reference (optional)</Label>
            <Input id="pay-ref" value={form.reference} onChange={(e) => set("reference", e.target.value)} placeholder="Receipt or transaction no." className="mt-1" />
          </div>
          <div>
            <Label htmlFor="pay-note">Note (optional)</Label>
            <Input id="pay-note" value={form.note} onChange={(e) => set("note", e.target.value)} placeholder="e.g. First instalment" className="mt-1" />
          </div>
          <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
          {current?.canDelete ? (
            confirmDelete ? (
              <div className="flex gap-2">
                <Button type="button" variant="ghost" className="flex-1" onClick={() => setConfirmDelete(false)}>Keep</Button>
                <Button type="button" className="flex-1 bg-red-600 hover:bg-red-700" disabled={busy} onClick={() => void run(() => deletePaymentAction(current.id), "Payment deleted.")}>
                  Delete payment
                </Button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)} className="w-full py-2 text-sm text-red-600">Delete payment</button>
            )
          ) : null}
        </form>
      </Sheet>
    </section>
  );
}
