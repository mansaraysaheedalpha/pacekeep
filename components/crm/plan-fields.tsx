"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addMonthsUtc, CARE_CURRENCIES } from "@/lib/clients/logic";

export type PlanForm = {
  id?: string;
  packageId: string | null;
  agreementId: string | null;
  name: string;
  currency: string;
  monthlyPrice: string;
  startedOn: string;
  renewsOn: string;
  foundingRate: boolean;
  foundingEndsOn: string;
  regularPrice: string;
  updatesPerMonth: string;
  status?: string;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);

export function blankPlan(startedOn: string, currency = "USD"): PlanForm {
  return {
    packageId: null, agreementId: null, name: "", currency, monthlyPrice: "", startedOn, renewsOn: iso(addMonthsUtc(day(startedOn), 12)),
    foundingRate: false, foundingEndsOn: "", regularPrice: "", updatesPerMonth: "2",
  };
}

/** Editable care-plan fields. Price fields are disabled when the user can't change prices. */
export function PlanFields({ plan, onChange, canPrice, idp }: { plan: PlanForm; onChange: (p: PlanForm) => void; canPrice: boolean; idp: string }) {
  const set = <K extends keyof PlanForm>(k: K, v: PlanForm[K]) => onChange({ ...plan, [k]: v });
  return (
    <div className="space-y-2 rounded-xl border border-gray-200 p-3">
      <div>
        <Label htmlFor={`${idp}-name`}>Care plan</Label>
        <Input id={`${idp}-name`} value={plan.name} onChange={(e) => set("name", e.target.value)} className="mt-1" placeholder="e.g. Essentials Care" required />
      </div>
      <div className="grid grid-cols-[6rem_1fr_1fr] gap-2">
        <div>
          <Label htmlFor={`${idp}-cur`}>Currency</Label>
          <select id={`${idp}-cur`} disabled={!canPrice} value={plan.currency} onChange={(e) => set("currency", e.target.value)} className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-2 text-sm">
            {CARE_CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor={`${idp}-price`}>Per month</Label>
          <Input id={`${idp}-price`} disabled={!canPrice} inputMode="numeric" value={plan.monthlyPrice} onChange={(e) => set("monthlyPrice", e.target.value)} className="mt-1" required />
        </div>
        <div>
          <Label htmlFor={`${idp}-upd`}>Updates / month</Label>
          <Input id={`${idp}-upd`} inputMode="numeric" value={plan.updatesPerMonth} onChange={(e) => set("updatesPerMonth", e.target.value)} className="mt-1" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor={`${idp}-start`}>Started</Label>
          <Input
            id={`${idp}-start`}
            type="date"
            value={plan.startedOn}
            onChange={(e) => onChange({ ...plan, startedOn: e.target.value, renewsOn: e.target.value ? iso(addMonthsUtc(day(e.target.value), 12)) : plan.renewsOn })}
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor={`${idp}-renew`}>Renews</Label>
          <Input id={`${idp}-renew`} type="date" value={plan.renewsOn} onChange={(e) => set("renewsOn", e.target.value)} className="mt-1" />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input type="checkbox" disabled={!canPrice} checked={plan.foundingRate} onChange={(e) => set("foundingRate", e.target.checked)} />
        Founding rate
      </label>
      {plan.foundingRate ? (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor={`${idp}-fend`}>Founding rate ends</Label>
            <Input id={`${idp}-fend`} disabled={!canPrice} type="date" value={plan.foundingEndsOn} onChange={(e) => set("foundingEndsOn", e.target.value)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor={`${idp}-reg`}>Then per month</Label>
            <Input id={`${idp}-reg`} disabled={!canPrice} inputMode="numeric" value={plan.regularPrice} onChange={(e) => set("regularPrice", e.target.value)} className="mt-1" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
