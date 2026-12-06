// Pure rules for invoices. No DB access here.

export const INVOICE_KINDS = ["deposit", "balance", "care", "other"] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];
export const INVOICE_KIND_LABEL: Record<InvoiceKind, string> = {
  deposit: "Deposit",
  balance: "Balance",
  care: "Monthly care",
  other: "Invoice",
};
export const INVOICE_CURRENCIES = ["USD", "SLE", "EUR", "GBP"] as const;
export const INVOICE_STATUSES = ["draft", "issued", "void"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** What people see: draft/void, or the paid state derived from payments. */
export type PayState = "draft" | "void" | "unpaid" | "part_paid" | "paid" | "overdue";
export const PAY_STATE_LABEL: Record<PayState, string> = {
  draft: "Draft",
  void: "Void",
  unpaid: "Unpaid",
  part_paid: "Part-paid",
  paid: "Paid",
  overdue: "Overdue",
};
export const PAY_STATE_STYLE: Record<PayState, string> = {
  draft: "bg-slate-100 text-slate-600",
  void: "bg-slate-100 text-slate-400 line-through",
  unpaid: "bg-amber-50 text-amber-700",
  part_paid: "bg-sky-50 text-sky-700",
  paid: "bg-emerald-50 text-emerald-700",
  overdue: "bg-rose-50 text-rose-700",
};

export const MAX_LINE_AMOUNT = 1_000_000_000;

export function invoiceLabel(number: number): string {
  return `INV-${String(number).padStart(4, "0")}`;
}

export type LineLike = { quantity: number; unitPrice: number };

export function invoiceTotal(lines: LineLike[]): number {
  return lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
}

export function amountPaid(payments: { amount: number }[]): number {
  return payments.reduce((s, p) => s + p.amount, 0);
}

export function invoiceBalance(total: number, paid: number): number {
  return Math.max(0, total - paid);
}

/** Derived state. Overdue = issued, past the due date, not fully paid. */
export function payState(
  inv: { status: string; dueOn: Date },
  total: number,
  paid: number,
  today: Date,
): PayState {
  if (inv.status === "void") return "void";
  if (inv.status === "draft") return "draft";
  if (paid >= total && total > 0) return "paid";
  if (total <= 0) return "paid";
  if (dayKey(inv.dueOn) < dayKey(today)) return "overdue";
  return paid > 0 ? "part_paid" : "unpaid";
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/** Outstanding (issued, not void) balance per currency. */
export function owedByCurrency(
  invoices: { status: string; currency: string; dueOn: Date; total: number; paid: number }[],
  today: Date,
): { owed: { currency: string; total: number }[]; overdue: { currency: string; total: number; count: number }[] } {
  const owed = new Map<string, number>();
  const over = new Map<string, { total: number; count: number }>();
  for (const i of invoices) {
    if (i.status !== "issued") continue;
    const bal = invoiceBalance(i.total, i.paid);
    if (bal <= 0) continue;
    owed.set(i.currency, (owed.get(i.currency) ?? 0) + bal);
    if (payState(i, i.total, i.paid, today) === "overdue") {
      const o = over.get(i.currency) ?? { total: 0, count: 0 };
      over.set(i.currency, { total: o.total + bal, count: o.count + 1 });
    }
  }
  return {
    owed: [...owed].map(([currency, total]) => ({ currency, total })).sort((a, b) => b.total - a.total),
    overdue: [...over].map(([currency, v]) => ({ currency, ...v })).sort((a, b) => b.total - a.total),
  };
}

/** 50% deposit / remainder split, matching the agreement template wording. */
export function depositSplit(oneOffTotal: number): { deposit: number; balance: number } {
  const deposit = Math.round(oneOffTotal / 2);
  return { deposit, balance: oneOffTotal - deposit };
}

/** Balance still to invoice: one-off total minus non-void deposit invoices already raised. */
export function balanceToInvoice(oneOffTotal: number, depositInvoiced: number): number {
  return Math.max(0, oneOffTotal - depositInvoiced);
}

// ── Care periods ─────────────────────────────────────────────────────

/** "YYYY-MM" for the UTC month containing d. */
export function periodKey(d: Date): string {
  return d.toISOString().slice(0, 7);
}

export function periodBounds(key: string): { start: Date; end: Date } {
  const [y, m] = key.split("-").map(Number);
  return { start: new Date(Date.UTC(y, m - 1, 1)), end: new Date(Date.UTC(y, m, 0)) };
}

export function periodLabel(key: string): string {
  const { start } = periodBounds(key);
  return start.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Active plans that still need a care invoice for this period (idempotent). */
export function plansNeedingCareInvoice<P extends { id: string; status: string; startedOn: Date }>(
  plans: P[],
  existing: { carePlanId: string | null; periodKey: string | null; status: string }[],
  key: string,
): P[] {
  const done = new Set(existing.filter((e) => e.status !== "void" && e.periodKey === key).map((e) => e.carePlanId));
  const { end } = periodBounds(key);
  return plans.filter((p) => p.status === "active" && p.startedOn <= end && !done.has(p.id));
}

export function addDaysUtc(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 86_400_000);
}

// ── Input cleaning ──────────────────────────────────────────────────

export type LineInput = { description?: string | null; quantity?: number | string | null; unitPrice?: number | string | null };
export type CleanLine = { description: string; quantity: number; unitPrice: number };

const toInt = (v: number | string | null | undefined) => {
  if (typeof v === "number") return v;
  const t = (v ?? "").toString().replace(/[,\s]/g, "");
  return /^-?\d+$/.test(t) ? Number(t) : NaN;
};

export function cleanLines(lines: LineInput[]): { ok: true; lines: CleanLine[] } | { ok: false; error: string } {
  const out: CleanLine[] = [];
  for (const l of lines) {
    const description = (l.description ?? "").trim().slice(0, 300);
    if (!description && (l.unitPrice === "" || l.unitPrice == null)) continue;
    if (!description) return { ok: false, error: "Each line needs a description." };
    const quantity = toInt(l.quantity ?? 1);
    const unitPrice = toInt(l.unitPrice);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10_000) return { ok: false, error: "Quantity must be a whole number." };
    if (!Number.isInteger(unitPrice) || unitPrice < 0 || unitPrice * quantity > MAX_LINE_AMOUNT) return { ok: false, error: "Enter prices as whole numbers." };
    out.push({ description, quantity, unitPrice });
  }
  if (!out.length) return { ok: false, error: "Add at least one line." };
  if (out.length > 50) return { ok: false, error: "Too many lines." };
  return { ok: true, lines: out };
}

export function parseDay(s: string | null | undefined): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
}

/** Issue / void: admin or the lead's owner. */
export function canIssueInvoice(actor: { userId: string; role: string }, lead: { ownerId: string | null }): boolean {
  return actor.role === "admin" || lead.ownerId === actor.userId;
}

export function isInvoiceEditable(status: string): boolean {
  return status === "draft";
}
