// Pure rules for payments received. No DB access here.

export const PAYMENT_METHODS = ["cash", "bank", "orange_money", "afrimoney", "card", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Cash",
  bank: "Bank transfer",
  orange_money: "Orange Money",
  afrimoney: "Afrimoney",
  card: "Card",
  other: "Other",
};
export const PAYMENT_CURRENCIES = ["SLE", "USD", "EUR", "GBP"] as const;
export const MAX_PAYMENT = 1_000_000_000;

export type PaymentInput = {
  amount?: number | string | null;
  currency?: string | null;
  receivedOn?: string | null; // YYYY-MM-DD
  method?: string | null;
  reference?: string | null;
  note?: string | null;
  proposalId?: string | null;
  agreementId?: string | null;
  invoiceId?: string | null;
};

export type CleanPayment = {
  amount: number;
  currency: string;
  receivedOn: Date;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  proposalId: string | null;
  agreementId: string | null;
  invoiceId: string | null;
};

const blank = (v: string | null | undefined, max: number) => {
  const t = (v ?? "").trim().slice(0, max);
  return t ? t : null;
};

export function cleanPayment(input: PaymentInput, now = new Date()): { ok: true; value: CleanPayment } | { ok: false; error: string } {
  const raw = typeof input.amount === "string" ? input.amount.replace(/[,\s]/g, "") : input.amount;
  const amount = typeof raw === "string" ? (/^\d+$/.test(raw) ? Number(raw) : NaN) : raw ?? NaN;
  if (!Number.isInteger(amount) || amount <= 0) return { ok: false, error: "Enter the amount received as a whole number." };
  if (amount > MAX_PAYMENT) return { ok: false, error: "That amount is too large." };
  const currency = (input.currency ?? "SLE").trim().toUpperCase();
  if (!(PAYMENT_CURRENCIES as readonly string[]).includes(currency)) return { ok: false, error: "Unsupported currency." };
  const d = input.receivedOn ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { ok: false, error: "Pick the date it was received." };
  const receivedOn = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(receivedOn.getTime()) || receivedOn.toISOString().slice(0, 10) !== d) return { ok: false, error: "Pick the date it was received." };
  // Allow a day of slack for time zones.
  if (receivedOn.getTime() > now.getTime() + 86_400_000) return { ok: false, error: "The date can't be in the future." };
  const method = (input.method ?? "") as PaymentMethod;
  if (!(PAYMENT_METHODS as readonly string[]).includes(method)) return { ok: false, error: "Pick how it was paid." };
  return {
    ok: true,
    value: {
      amount,
      currency,
      receivedOn,
      method,
      reference: blank(input.reference, 120),
      note: blank(input.note, 1000),
      proposalId: blank(input.proposalId, 50),
      agreementId: blank(input.agreementId, 50),
      invoiceId: blank(input.invoiceId, 50),
    },
  };
}

/** Total received per currency, largest first. */
export function totalsByCurrency(payments: { amount: number; currency: string }[]): { currency: string; total: number }[] {
  const m = new Map<string, number>();
  for (const p of payments) m.set(p.currency, (m.get(p.currency) ?? 0) + p.amount);
  return [...m.entries()].map(([currency, total]) => ({ currency, total })).sort((a, b) => b.total - a.total);
}

/** Cash collected on or after `from` (null = all time). */
export function collectedSince(payments: { amount: number; currency: string; receivedOn: Date }[], from: Date | null) {
  const xs = from ? payments.filter((p) => p.receivedOn >= from) : payments;
  return { count: xs.length, byCurrency: totalsByCurrency(xs) };
}

/** How much of the deal value is still to collect (same currency only). */
export function balanceDue(dealValue: number | null, received: number): number | null {
  if (dealValue === null || dealValue <= 0) return null;
  return Math.max(0, dealValue - received);
}

/** Admin, whoever recorded it, or the lead's owner can delete a payment. */
export function canDeletePayment(
  user: { userId: string; role: string },
  payment: { recordedBy: string | null },
  lead: { ownerId: string | null },
): boolean {
  return user.role === "admin" || payment.recordedBy === user.userId || lead.ownerId === user.userId;
}

export function paymentText(p: { amount: number; currency: string; method: PaymentMethod; receivedOn: Date }): string {
  return `Payment received: ${p.currency} ${p.amount.toLocaleString("en-US")} by ${PAYMENT_METHOD_LABEL[p.method]} on ${p.receivedOn.toISOString().slice(0, 10)}.`;
}
