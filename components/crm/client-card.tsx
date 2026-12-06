"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Handshake } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { setUpClientAction } from "@/app/_actions/invoices-clients";
import { formatMoney } from "@/lib/crm/constants";
import { PlanFields, type PlanForm } from "./plan-fields";

export type LeadClient = {
  id: string;
  status: string;
  startedOn: string;
  plans: { id: string; name: string; status: string; currency: string; monthlyPrice: number }[];
} | null;

// Shown on a won lead: link to the client, or set one up (prefilled from the deal).
export function ClientCard({ leadId, client, prefill, canPrice, today }: { leadId: string; client: LeadClient; prefill: PlanForm[]; canPrice: boolean; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [startedOn, setStartedOn] = useState(today);
  const [plans, setPlans] = useState<PlanForm[]>(prefill);

  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await setUpClientAction(leadId, {
        startedOn,
        plans: plans.map((p) => ({ ...p, regularPrice: p.regularPrice || null, foundingEndsOn: p.foundingEndsOn || null })),
      });
      if (!r.ok) return showToast({ kind: "error", message: r.error });
      showToast({ kind: "success", message: "Client set up." });
      router.push(`/crm/clients/${r.data.id}`);
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-5 px-5">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Client</h2>
      {client ? (
        <Link href={`/crm/clients/${client.id}`} className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 hover:bg-gray-50">
          <Handshake className="h-4 w-4 text-[#2E7D45]" />
          <span className="min-w-0 flex-1 text-sm">
            <span className="block font-medium text-gray-900">Client since {client.startedOn}{client.status !== "active" ? ` · ${client.status}` : ""}</span>
            <span className="block truncate text-xs text-gray-500">
              {client.plans.filter((p) => p.status === "active").map((p) => `${p.name} ${p.currency} ${formatMoney(p.monthlyPrice)}/mo`).join(" · ") || "No active care plan"}
            </span>
          </span>
        </Link>
      ) : (
        <div className="rounded-xl border border-dashed border-gray-300 px-4 py-3">
          <p className="text-sm text-gray-600">Won. Set them up as a client to track care plans, updates and monthly invoices.</p>
          <Button type="button" size="sm" className="mt-2" onClick={() => setOpen(true)}>Set up client</Button>
        </div>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="Set up client">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div>
            <Label htmlFor="cl-start">Client since</Label>
            <Input id="cl-start" type="date" value={startedOn} onChange={(e) => setStartedOn(e.target.value)} className="mt-1" />
          </div>
          {plans.map((p, i) => (
            <div key={i}>
              <PlanFields idp={`pl${i}`} plan={p} canPrice={canPrice} onChange={(np) => setPlans(plans.map((x, j) => (j === i ? np : x)))} />
              <button type="button" className="mt-1 text-xs text-red-600" onClick={() => setPlans(plans.filter((_, j) => j !== i))}>Remove plan</button>
            </div>
          ))}
          {plans.length === 0 ? <p className="text-xs text-gray-500">No monthly items found on the deal. You can add a care plan later on the client page.</p> : null}
          <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : "Set up client"}</Button>
        </form>
      </Sheet>
    </section>
  );
}
