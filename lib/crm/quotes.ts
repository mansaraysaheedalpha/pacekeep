// Client-safe quote maths. Amounts are whole currency units (no cents),
// matching Lead.value.

export type QuoteLine = { description: string; quantity: number; unitPrice: number };

export function quoteTotals(lines: QuoteLine[], discount: number, taxPercent: number) {
  const subtotal = lines.reduce((n, l) => n + l.quantity * l.unitPrice, 0);
  const afterDiscount = Math.max(0, subtotal - discount);
  const tax = Math.round((afterDiscount * taxPercent) / 100);
  return { subtotal, discount: Math.min(discount, subtotal), tax, total: afterDiscount + tax };
}

export const QUOTE_STATUS_LABEL = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
} as const;
export type QuoteStatusValue = keyof typeof QUOTE_STATUS_LABEL;

export const QUOTE_STATUS_STYLE: Record<QuoteStatusValue, string> = {
  draft: "bg-gray-100 text-gray-700",
  sent: "bg-sky-50 text-sky-700",
  accepted: "bg-emerald-50 text-emerald-800",
  declined: "bg-red-50 text-red-700",
};

export const CURRENCIES = ["SLE", "USD", "EUR", "GBP"] as const;

export function quoteNumberLabel(n: number): string {
  return `Q-${String(n).padStart(4, "0")}`;
}
