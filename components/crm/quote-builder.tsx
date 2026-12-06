"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { createQuoteAction } from "@/app/_actions/quotes";
import { formatMoney } from "@/lib/crm/constants";
import { CURRENCIES, quoteTotals } from "@/lib/crm/quotes";
import type { ClientPackage } from "./packages-screen";

type Line = { description: string; quantity: string; unitPrice: string };

const toInt = (v: string) => {
  const n = Number(v.replace(/[^\d]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

export function QuoteBuilder({
  leadId,
  company,
  packages,
  defaultCurrency,
}: {
  leadId: string;
  company: string;
  packages: ClientPackage[];
  defaultCurrency?: string;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [currency, setCurrency] = useState<(typeof CURRENCIES)[number]>(
    (CURRENCIES as readonly string[]).includes(defaultCurrency ?? "") ? (defaultCurrency as (typeof CURRENCIES)[number]) : "USD",
  );
  const [discount, setDiscount] = useState("");
  const [taxPercent, setTaxPercent] = useState("");
  const [validUntil, setValidUntil] = useState(() => {
    const d = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parsedLines = lines.map((l) => ({
    description: l.description.trim(),
    quantity: Math.max(1, toInt(l.quantity) || 1),
    unitPrice: toInt(l.unitPrice),
  }));
  const totals = quoteTotals(parsedLines, toInt(discount), Math.min(100, toInt(taxPercent)));

  function addPackage(p: ClientPackage) {
    setLines((ls) => [
      ...ls,
      {
        description: p.description ? `${p.name} — ${p.description}` : p.name,
        quantity: "1",
        unitPrice: String(p.price),
      },
    ]);
  }

  function update(i: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  async function save() {
    setError(null);
    setBusy(true);
    try {
      const res = await createQuoteAction({
        leadId,
        currency,
        discount: toInt(discount),
        taxPercent: Math.min(100, toInt(taxPercent)),
        validUntil,
        notes,
        items: parsedLines,
      });
      if (!res.ok) return setError(res.error);
      showToast({ kind: "success", message: "Quote created." });
      router.push(`/crm/quotes/${res.data.id}`);
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-10">
      <header className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-3">
        <Link href={`/crm/${leadId}`} aria-label="Back to lead" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-gray-900">New quote</h1>
          <p className="truncate text-xs text-gray-500">for {company}</p>
        </div>
      </header>

      <section className="space-y-4 px-5 pt-4">
        {packages.length > 0 ? (
          <div>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Add from your packages</h2>
            <div className="flex flex-wrap gap-2">
              {packages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addPackage(p)}
                  className="rounded-full border border-gray-200 bg-white px-3 py-1 text-sm text-gray-700 hover:border-[#2E7D45]"
                >
                  + {p.name} · {formatMoney(p.price)}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm text-gray-500">
            Tip: set up <Link href="/crm/packages" className="text-[#2E7D45] underline">service packages</Link> to add standard items in one tap.
          </p>
        )}

        <div className="space-y-3">
          {lines.map((l, i) => (
            <div key={i} className="rounded-xl border border-gray-200 bg-white p-3">
              <div className="flex items-start gap-2">
                <Textarea
                  aria-label={`Line ${i + 1} description`}
                  rows={2}
                  value={l.description}
                  onChange={(e) => update(i, { description: e.target.value })}
                  placeholder="Description"
                  className="flex-1"
                />
                <button type="button" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="grid h-9 w-9 place-items-center rounded-full text-red-600 hover:bg-red-50">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <div>
                  <Label className="text-xs font-normal text-gray-600" htmlFor={`q-${i}`}>Qty</Label>
                  <Input id={`q-${i}`} inputMode="numeric" value={l.quantity} onChange={(e) => update(i, { quantity: e.target.value })} className="h-9" />
                </div>
                <div>
                  <Label className="text-xs font-normal text-gray-600" htmlFor={`p-${i}`}>Unit price</Label>
                  <Input id={`p-${i}`} inputMode="numeric" value={l.unitPrice} onChange={(e) => update(i, { unitPrice: e.target.value })} className="h-9" />
                </div>
                <div className="text-right">
                  <span className="text-xs text-gray-600">Amount</span>
                  <p className="pt-2 text-sm font-medium tabular-nums">{formatMoney(parsedLines[i].quantity * parsedLines[i].unitPrice)}</p>
                </div>
              </div>
            </div>
          ))}
          <Button type="button" variant="secondary" className="w-full" onClick={() => setLines((ls) => [...ls, { description: "", quantity: "1", unitPrice: "" }])}>
            <Plus className="mr-1 h-4 w-4" /> Add custom line
          </Button>
        </div>

        <div className="grid grid-cols-3 gap-3 rounded-xl border border-gray-200 bg-white p-4">
          <div>
            <Label htmlFor="q-cur" className="text-xs font-normal text-gray-600">Currency</Label>
            <select id="q-cur" value={currency} onChange={(e) => setCurrency(e.target.value as (typeof CURRENCIES)[number])} className="mt-1 h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-sm">
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="q-disc" className="text-xs font-normal text-gray-600">Discount</Label>
            <Input id="q-disc" inputMode="numeric" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" className="mt-1 h-9" />
          </div>
          <div>
            <Label htmlFor="q-tax" className="text-xs font-normal text-gray-600">Tax %</Label>
            <Input id="q-tax" inputMode="numeric" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} placeholder="0" className="mt-1 h-9" />
          </div>
          <div className="col-span-3">
            <Label htmlFor="q-valid" className="text-xs font-normal text-gray-600">Valid until</Label>
            <Input id="q-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className="mt-1 h-9" />
          </div>
          <div className="col-span-3">
            <Label htmlFor="q-notes" className="text-xs font-normal text-gray-600">Terms / notes (shown on the quote)</Label>
            <Textarea id="q-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. 50% deposit to start, balance on delivery." className="mt-1" />
          </div>
        </div>

        <dl className="space-y-1 rounded-xl border border-gray-200 bg-white p-4 text-sm tabular-nums">
          <div className="flex justify-between"><dt className="text-gray-600">Subtotal</dt><dd>{formatMoney(totals.subtotal)}</dd></div>
          {totals.discount ? <div className="flex justify-between"><dt className="text-gray-600">Discount</dt><dd>−{formatMoney(totals.discount)}</dd></div> : null}
          {totals.tax ? <div className="flex justify-between"><dt className="text-gray-600">Tax</dt><dd>{formatMoney(totals.tax)}</dd></div> : null}
          <div className="flex justify-between border-t border-gray-100 pt-1 text-base font-semibold"><dt>Total</dt><dd>{currency} {formatMoney(totals.total)}</dd></div>
        </dl>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <Button className="w-full" disabled={busy || lines.length === 0} onClick={save}>
          {busy ? "Creating…" : "Create quote"}
        </Button>
      </section>
    </main>
  );
}
