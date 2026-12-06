// Pure rules for clients and care plans. No DB access here.

export const CLIENT_STATUSES = ["active", "paused", "ended"] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];
export const CARE_CURRENCIES = ["USD", "SLE", "EUR", "GBP"] as const;

/** Same day-of-month, n months later (clamped to the month's last day). */
export function addMonthsUtc(d: Date, n: number): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last)));
}

/** Default renewal: start + 12 months. */
export function renewalDate(startedOn: Date, months = 12): Date {
  return addMonthsUtc(startedOn, months);
}

/** Founding rate ends after `months` (month 13 is the first at the regular price for 12). */
export function foundingEndDate(startedOn: Date, months: number | null | undefined): Date | null {
  if (!months || months <= 0) return null;
  return addMonthsUtc(startedOn, months);
}

/** Price charged for a month starting on `on`. */
export function priceOn(plan: { monthlyPrice: number; foundingRate: boolean; foundingEndsOn: Date | null; regularPrice: number | null }, on: Date): number {
  if (plan.foundingRate && plan.foundingEndsOn && plan.regularPrice != null && on >= plan.foundingEndsOn) return plan.regularPrice;
  return plan.monthlyPrice;
}

/** Default monthly allowance from a package name/description. */
export function defaultUpdatesPerMonth(text: string | null | undefined): number {
  const t = (text ?? "").toLowerCase();
  const m = /(\d+)\s*(content\s*)?updates?/.exec(t);
  if (m) return Number(m[1]);
  if (t.includes("monthly care")) return 4;
  if (t.includes("essentials")) return 2;
  return 2;
}

const monthKey = (d: Date) => d.toISOString().slice(0, 7);

/** Updates logged in the UTC month of `today`, and whether the allowance is reached. */
export function monthlyUsage(requests: { requestedOn: Date }[], allowance: number, today: Date) {
  const k = monthKey(today);
  const used = requests.filter((r) => monthKey(r.requestedOn) === k).length;
  return { used, allowance, atLimit: allowance > 0 && used >= allowance, over: Math.max(0, used - allowance) };
}

/** Is the n-th update this month (1-based) over the allowance? */
export function isOverAllowance(position: number, allowance: number): boolean {
  return position > allowance;
}

export function withinDays(d: Date | null, today: Date, days: number): boolean {
  if (!d) return false;
  const diff = (d.getTime() - today.getTime()) / 86_400_000;
  return diff >= 0 && diff <= days;
}

/** Monthly recurring revenue per currency from active plans (price as of today). */
export function mrrByCurrency(
  plans: { status: string; currency: string; monthlyPrice: number; foundingRate: boolean; foundingEndsOn: Date | null; regularPrice: number | null }[],
  today: Date,
) {
  const m = new Map<string, number>();
  for (const p of plans) if (p.status === "active") m.set(p.currency, (m.get(p.currency) ?? 0) + priceOn(p, today));
  return [...m].map(([currency, total]) => ({ currency, total })).sort((a, b) => b.total - a.total);
}

export type PlanPrefill = {
  packageId: string | null;
  name: string;
  currency: string;
  monthlyPrice: number;
  foundingRate: boolean;
  regularAfterMonths: number | null;
  regularPrice: number | null;
  updatesPerMonth: number;
};

/** Monthly items from an accepted proposal → care-plan prefills. */
export function prefillFromItems(
  items: { packageId: string | null; name: string; description: string | null; billing: string; unitPrice: number; quantity: number; offerGroup: string | null; regularPrice: number | null; regularAfterMonths: number | null; rate: number }[],
  currency: string,
): PlanPrefill[] {
  return items
    .filter((i) => i.billing === "monthly")
    .map((i) => ({
      packageId: i.packageId,
      name: i.name,
      currency,
      monthlyPrice: i.unitPrice * i.quantity,
      foundingRate: !!i.offerGroup && i.regularPrice != null,
      regularAfterMonths: i.regularAfterMonths,
      regularPrice: i.regularPrice != null ? Math.round(i.regularPrice * (i.rate || 1)) : null,
      updatesPerMonth: defaultUpdatesPerMonth(`${i.name} ${i.description ?? ""}`),
    }));
}

/** Editing care-plan prices: admin or lead owner. */
export function canEditPlanPrice(actor: { userId: string; role: string }, lead: { ownerId: string | null }): boolean {
  return actor.role === "admin" || lead.ownerId === actor.userId;
}

/**
 * Members (not admin/owner) may only use the deal's prices when setting up a client.
 * Each plan must match an unused prefill on currency, monthly price, founding flag and regular price.
 */
export function setupPriceBlocker(
  plans: { currency: string; monthlyPrice: number; foundingRate: boolean; regularPrice: number | null }[],
  prefills: { currency: string; monthlyPrice: number; foundingRate: boolean; regularPrice: number | null }[],
): string | null {
  const left = [...prefills];
  for (const p of plans) {
    const i = left.findIndex(
      (f) => f.currency === p.currency && f.monthlyPrice === p.monthlyPrice && f.foundingRate === p.foundingRate && (p.foundingRate ? f.regularPrice === p.regularPrice : true),
    );
    if (i < 0) return "Only an admin or the lead's owner can set care-plan prices. Use the prices from the deal.";
    left.splice(i, 1);
  }
  return null;
}
