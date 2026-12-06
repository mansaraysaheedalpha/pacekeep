// Pure rules for a lead's money figures. `value` is the salesperson's
// estimate; `acceptedValue` is what the client actually accepted (set when
// a quote or proposal is accepted). Won revenue prefers the accepted value.

export type DealValues = { value: number | null; acceptedValue?: number | null };

export function wonValueOf(l: DealValues): number {
  return l.acceptedValue ?? l.value ?? 0;
}

/** The value to record when a proposal is accepted: one-off total plus one month of recurring. */
export function proposalAcceptedValue(totals: { oneOff: number; monthly: number }): number {
  return totals.oneOff + totals.monthly;
}
