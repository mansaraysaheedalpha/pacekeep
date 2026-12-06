"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Check, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import {
  createCareInvoiceAction, deleteUpdateAction, logContentUpdateAction, savePlanAction, setUpdateDoneAction, updateClientAction,
} from "@/app/_actions/invoices-clients";
import { CLIENT_STATUSES } from "@/lib/clients/logic";
import { formatMoney } from "@/lib/crm/constants";
import { cn } from "@/lib/utils";
import { InvoiceList, type InvoiceSummary } from "./invoices-section";
import { blankPlan, PlanFields, type PlanForm } from "./plan-fields";

type PlanView = {
  form: PlanForm;
  priceNow: number;
  used: number;
  atLimit: boolean;
  thisMonth: { id: string; requestedOn: string; description: string; status: string; over: boolean }[];
};

type R = { ok: true } | { ok: false; error: string };

export function ClientScreen({
  client,
  plans,
  invoices,
  canPrice,
  today,
  defaultCurrency = "USD",
}: {
  client: { id: string; status: string; startedOn: string; notes: string | null; lead: { id: string; company: string } };
  plans: PlanView[];
  invoices: InvoiceSummary[];
  canPrice: boolean;
  today: string;
  defaultCurrency?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editPlan, setEditPlan] = useState<PlanForm | null>(null);
  const [logFor, setLogFor] = useState<PlanView | null>(null);
  const [log, setLog] = useState({ description: "", requestedOn: today, done: false });

  async function run(fn: () => Promise<R>, ok: string | ((r: R) => string)) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fn();
      if (!r.ok) return showToast({ kind: "error", message: r.error });
      showToast({ kind: "success", message: typeof ok === "string" ? ok : ok(r) });
      setEditPlan(null);
      setLogFor(null);
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-32">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href="/crm/clients" aria-label="Back to clients" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold text-gray-900">{client.lead.company}</h1>
          <p className="text-sm text-gray-500">
            Client since {client.startedOn} · <Link href={`/crm/${client.lead.id}`} className="text-[#2E7D45]">Lead</Link>
          </p>
        </div>
        <select
          aria-label="Client status"
          value={client.status}
          onChange={(e) => void run(() => updateClientAction(client.id, { status: e.target.value }), "Saved.")}
          className="h-9 rounded-md border border-gray-300 bg-white px-2 text-sm"
        >
          {CLIENT_STATUSES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
        </select>
      </header>

      <section className="mx-5 mt-5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Care plans</h2>
          {canPrice ? (
            <button type="button" onClick={() => setEditPlan(blankPlan(today, defaultCurrency))} className="flex items-center gap-1 text-sm font-medium text-[#2E7D45]">
              <Plus className="h-4 w-4" /> Add plan
            </button>
          ) : null}
        </div>
        {plans.length === 0 ? <p className="text-sm text-gray-500">No care plans.</p> : null}
        <div className="space-y-3">
          {plans.map((p) => {
            const f = p.form;
            const allowance = Number(f.updatesPerMonth) || 0;
            return (
              <div key={f.id} className={cn("rounded-xl border bg-white px-4 py-3", f.status === "ended" ? "border-gray-200 opacity-60" : "border-gray-200")}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-gray-900">{f.name}{f.status === "ended" ? " (ended)" : ""}</p>
                    <p className="text-xs text-gray-500">{f.currency} {formatMoney(p.priceNow)}/month · renews {f.renewsOn}</p>
                    {f.foundingRate && f.foundingEndsOn ? (
                      <p className="text-xs text-gray-500">
                        Founding rate ends {f.foundingEndsOn}{f.regularPrice ? `, then ${f.currency} ${formatMoney(Number(f.regularPrice))}/month` : ""}
                      </p>
                    ) : null}
                  </div>
                  <button type="button" className="text-sm text-[#2E7D45]" onClick={() => setEditPlan(f)}>Edit</button>
                </div>
                <p className={cn("mt-2 text-sm", p.atLimit ? "text-amber-700" : "text-gray-700")}>
                  {p.atLimit ? <AlertTriangle className="mr-1 inline h-4 w-4" /> : null}
                  Used {p.used} of {allowance} updates this month{p.atLimit ? ". Allowance reached." : "."}
                </p>
                {p.thisMonth.length ? (
                  <ul className="mt-1 space-y-1">
                    {p.thisMonth.map((r) => (
                      <li key={r.id} className="flex items-center gap-2 text-sm">
                        <button
                          type="button"
                          aria-label={r.status === "done" ? "Mark not done" : "Mark done"}
                          onClick={() => void run(() => setUpdateDoneAction(r.id, r.status !== "done"), "Saved.")}
                          className={cn("grid h-5 w-5 place-items-center rounded border", r.status === "done" ? "border-[#2E7D45] bg-[#2E7D45] text-white" : "border-gray-300")}
                        >
                          {r.status === "done" ? <Check className="h-3 w-3" /> : null}
                        </button>
                        <span className="flex-1 text-gray-800">{r.description}</span>
                        {r.over ? <span className="rounded-full bg-amber-50 px-2 text-xs text-amber-700">over allowance</span> : null}
                        <span className="text-xs text-gray-500">{r.requestedOn}</span>
                        <button type="button" className="text-xs text-gray-400" onClick={() => void run(() => deleteUpdateAction(r.id), "Removed.")}>×</button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {f.status !== "ended" ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => { setLog({ description: "", requestedOn: today, done: false }); setLogFor(p); }}>Log update</Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void (async () => {
                          if (busy) return;
                          setBusy(true);
                          try {
                            const r = await createCareInvoiceAction(f.id!);
                            if (!r.ok) return showToast({ kind: "error", message: r.error });
                            router.push(`/crm/invoices/${r.data.id}`);
                          } catch {
                            showNetworkErrorToast();
                          } finally {
                            setBusy(false);
                          }
                        })()
                      }
                    >
                      Invoice this month
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      <section className="mx-5 mt-5">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Invoices</h2>
        {invoices.length === 0 ? <p className="text-sm text-gray-500">No invoices yet.</p> : <InvoiceList invoices={invoices} />}
      </section>

      <Sheet open={editPlan !== null} onClose={() => setEditPlan(null)} title={editPlan?.id ? "Edit care plan" : "Add care plan"}>
        {editPlan ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => savePlanAction(client.id, editPlan.id ?? null, { ...editPlan, regularPrice: editPlan.regularPrice || null, foundingEndsOn: editPlan.foundingEndsOn || null }), "Saved.");
            }}
          >
            <PlanFields idp="ep" plan={editPlan} onChange={setEditPlan} canPrice={canPrice} />
            {editPlan.id ? (
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={editPlan.status === "ended"} onChange={(e) => setEditPlan({ ...editPlan, status: e.target.checked ? "ended" : "active" })} />
                Plan has ended
              </label>
            ) : null}
            {!canPrice ? <p className="text-xs text-gray-500">Only an admin or the lead's owner can change prices.</p> : null}
            <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
          </form>
        ) : null}
      </Sheet>

      <Sheet open={logFor !== null} onClose={() => setLogFor(null)} title="Log content update">
        {logFor ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => logContentUpdateAction(logFor.form.id!, log), "Update logged.");
            }}
          >
            {logFor.atLimit ? (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
                This month's allowance is used up. You can still log it; it'll be marked over allowance.
              </p>
            ) : null}
            <div>
              <Label htmlFor="lu-desc">What did they ask for?</Label>
              <Input id="lu-desc" value={log.description} onChange={(e) => setLog({ ...log, description: e.target.value })} className="mt-1" required />
            </div>
            <div>
              <Label htmlFor="lu-date">Requested on</Label>
              <Input id="lu-date" type="date" value={log.requestedOn} onChange={(e) => setLog({ ...log, requestedOn: e.target.value })} className="mt-1" />
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={log.done} onChange={(e) => setLog({ ...log, done: e.target.checked })} /> Already done
            </label>
            <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
          </form>
        ) : null}
      </Sheet>
    </main>
  );
}
