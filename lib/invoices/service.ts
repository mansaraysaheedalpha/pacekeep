import "server-only";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { todayUtc } from "@/lib/date";
import { proposalTotals } from "@/lib/proposals/logic";
import { priceOn } from "@/lib/clients/logic";
import {
  addDaysUtc, amountPaid, balanceToInvoice, canIssueInvoice, cleanLines, depositSplit, INVOICE_CURRENCIES, INVOICE_KINDS, invoiceBalance,
  invoiceLabel, invoiceTotal, isInvoiceEditable, parseDay, payState, periodBounds, periodKey, periodLabel, plansNeedingCareInvoice,
  type InvoiceKind, type LineInput,
} from "@/lib/invoices/logic";

// Invoices. Paid state is derived from linked payments (lib/payments).
// Members create and edit drafts; issuing/voiding: admin or lead owner.
// generateCareInvoices() is safe to call from a cron later (idempotent).

export type Ctx = { workspaceId: string; userId: string; role: string; by?: "assistant" };
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

const DUE_DAYS = 14;

function revalidate(leadId: string, id?: string) {
  revalidatePath(`/crm/${leadId}`);
  if (id) revalidatePath(`/crm/invoices/${id}`);
  revalidatePath("/crm", "layout");
  revalidatePath("/");
}

const invoiceInclude = {
  lines: { orderBy: { position: "asc" as const } },
  payments: { select: { id: true, amount: true, currency: true, receivedOn: true, method: true, reference: true } },
  lead: { select: { id: true, company: true, contactName: true, phone: true, email: true, ownerId: true } },
} satisfies Prisma.InvoiceInclude;

export type InvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;

/** Adds total / paid / balance / state to an invoice row. */
export function summarize<T extends { status: string; dueOn: Date; lines: { quantity: number; unitPrice: number }[]; payments: { amount: number }[] }>(inv: T, today = todayUtc()) {
  const total = invoiceTotal(inv.lines);
  const paid = amountPaid(inv.payments);
  return { ...inv, total, paid, balance: invoiceBalance(total, paid), state: payState(inv, total, paid, today) };
}

export async function listInvoices(workspaceId: string, opts: { leadId?: string; clientId?: string; clientOrLead?: { clientId: string; leadId: string }; take?: number } = {}) {
  const rows = await prisma.invoice.findMany({
    where: {
      workspaceId,
      ...(opts.leadId ? { leadId: opts.leadId } : {}),
      ...(opts.clientId ? { clientId: opts.clientId } : {}),
      // A client's invoices include the deal's (deposit/balance) ones raised on its lead.
      ...(opts.clientOrLead ? { OR: [{ clientId: opts.clientOrLead.clientId }, { leadId: opts.clientOrLead.leadId }] } : {}),
    },
    orderBy: { number: "desc" },
    take: opts.take ?? 200,
    include: { lines: { select: { quantity: true, unitPrice: true } }, payments: { select: { amount: true } }, lead: { select: { id: true, company: true } } },
  });
  const today = todayUtc();
  return rows.map((r) => summarize(r, today));
}

export async function getInvoice(workspaceId: string, id: string) {
  const inv = await prisma.invoice.findFirst({ where: { id, workspaceId }, include: invoiceInclude });
  return inv ? summarize(inv) : null;
}

/** Issued, unpaid invoices across the workspace (for Today and Insights). */
export async function openInvoices(workspaceId: string) {
  const rows = await prisma.invoice.findMany({
    where: { workspaceId, status: "issued" },
    include: { lines: { select: { quantity: true, unitPrice: true } }, payments: { select: { amount: true } }, lead: { select: { id: true, company: true } } },
  });
  const today = todayUtc();
  return rows.map((r) => summarize(r, today)).filter((r) => r.balance > 0);
}

type Draft = {
  leadId: string;
  kind: InvoiceKind;
  currency: string;
  lines: LineInput[];
  issuedOn?: string | null;
  dueOn?: string | null;
  notes?: string | null;
  clientId?: string | null;
  carePlanId?: string | null;
  agreementId?: string | null;
  proposalId?: string | null;
  periodKey?: string | null;
};

async function insert(ctx: Ctx, d: Draft): Promise<Result<{ id: string; label: string; undoId?: string }>> {
  const lead = await prisma.lead.findFirst({ where: { id: d.leadId, workspaceId: ctx.workspaceId }, select: { id: true, company: true, client: { select: { id: true } } } });
  if (!lead) return fail("Lead not found.");
  if (!(INVOICE_KINDS as readonly string[]).includes(d.kind)) return fail("Unknown invoice kind.");
  const currency = d.currency.toUpperCase();
  if (!(INVOICE_CURRENCIES as readonly string[]).includes(currency)) return fail("Unsupported currency.");
  const c = cleanLines(d.lines);
  if (!c.ok) return fail(c.error);
  const issuedOn = parseDay(d.issuedOn) ?? todayUtc();
  const dueOn = parseDay(d.dueOn) ?? addDaysUtc(issuedOn, DUE_DAYS);
  if (dueOn < issuedOn) return fail("The due date can't be before the issue date.");
  const period = d.periodKey ? periodBounds(d.periodKey) : null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const last = await prisma.invoice.aggregate({ where: { workspaceId: ctx.workspaceId }, _max: { number: true } });
    const number = (last._max.number ?? 0) + 1;
    try {
      const inv = await prisma.invoice.create({
        data: {
          workspaceId: ctx.workspaceId, leadId: d.leadId, clientId: d.clientId ?? lead.client?.id ?? null, carePlanId: d.carePlanId ?? null,
          agreementId: d.agreementId ?? null, proposalId: d.proposalId ?? null, number, kind: d.kind, currency, issuedOn, dueOn,
          periodKey: d.periodKey ?? null, periodStart: period?.start ?? null, periodEnd: period?.end ?? null,
          notes: d.notes?.trim().slice(0, 2000) || null, createdBy: ctx.userId,
          lines: { create: c.lines.map((l, i) => ({ ...l, position: i })) },
        },
        select: { id: true },
      });
      let undoId: string | undefined;
      if (ctx.by === "assistant") {
        const a = await prisma.assistantAction.create({
          data: { workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "invoice_created", label: `Drafted invoice ${invoiceLabel(number)} for ${lead.company}`, targetId: inv.id, before: {}, after: { leadId: d.leadId } },
          select: { id: true },
        });
        undoId = a.id;
      }
      revalidate(d.leadId, inv.id);
      return { ok: true, data: { id: inv.id, label: invoiceLabel(number), undoId } };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        const t = (e.meta?.target ?? "") as string | string[];
        if (String(t).includes("period")) return fail("There is already an invoice for this plan and month.");
        continue; // number taken: retry
      }
      throw e;
    }
  }
  return fail("Couldn't create the invoice. Try again.");
}

export async function createInvoice(ctx: Ctx, input: Omit<Draft, "periodKey" | "carePlanId">): Promise<Result<{ id: string; label: string; undoId?: string }>> {
  return insert(ctx, { ...input, kind: input.kind === "care" ? "other" : input.kind });
}

/** Deposit (50% of one-off total) or balance (the rest) from an accepted proposal or signed agreement. */
export async function createFromDeal(
  ctx: Ctx,
  leadId: string,
  kind: "deposit" | "balance",
  opts: { proposalId?: string | null; agreementId?: string | null; amount?: number | null } = {},
): Promise<Result<{ id: string; label: string; undoId?: string }>> {
  let agreementId = opts.agreementId ?? null;
  let proposalId = opts.proposalId ?? null;
  if (agreementId) {
    const a = await prisma.agreement.findFirst({ where: { id: agreementId, leadId, workspaceId: ctx.workspaceId }, select: { proposalId: true, status: true } });
    if (!a) return fail("That agreement isn't on this lead.");
    proposalId = proposalId ?? a.proposalId;
  }
  if (!proposalId) {
    const p = await prisma.proposal.findFirst({ where: { leadId, workspaceId: ctx.workspaceId, status: "accepted" }, orderBy: { decidedAt: "desc" }, select: { id: true } });
    proposalId = p?.id ?? null;
  }
  if (!proposalId) return fail("No accepted proposal to invoice from.");
  const p = await prisma.proposal.findFirst({ where: { id: proposalId, leadId, workspaceId: ctx.workspaceId }, include: { items: true } });
  if (!p) return fail("That proposal isn't on this lead.");
  if (p.status !== "accepted" && !agreementId) return fail("The proposal hasn't been accepted.");
  if (!agreementId) {
    const a = await prisma.agreement.findFirst({ where: { proposalId, workspaceId: ctx.workspaceId, status: { not: "cancelled" } }, orderBy: { createdAt: "desc" }, select: { id: true } });
    agreementId = a?.id ?? null;
  }
  const oneOff = proposalTotals(p.items).oneOff;
  if (oneOff <= 0) return fail("This proposal has no one-off items to invoice.");
  let amount: number;
  if (kind === "deposit") {
    amount = depositSplit(oneOff).deposit;
  } else {
    const deposits = await prisma.invoice.findMany({
      where: { workspaceId: ctx.workspaceId, leadId, proposalId, kind: "deposit", status: { not: "void" } },
      select: { lines: { select: { quantity: true, unitPrice: true } } },
    });
    const invoiced = deposits.reduce((s, d) => s + invoiceTotal(d.lines), 0);
    amount = deposits.length ? balanceToInvoice(oneOff, invoiced) : depositSplit(oneOff).balance;
  }
  if (opts.amount != null) amount = opts.amount;
  if (!(amount > 0)) return fail("Nothing left to invoice.");
  const what = kind === "deposit" ? "Kickoff deposit (50% of setup fee)" : "Final balance of setup fee";
  return insert(ctx, {
    leadId, kind, currency: p.currency, proposalId, agreementId,
    lines: [{ description: what, quantity: 1, unitPrice: amount }],
    notes: kind === "deposit" ? "Payable on signing." : "Payable before public launch.",
  });
}

/** One care invoice for a plan and month (default: this month). */
export async function createCareInvoice(ctx: Ctx, carePlanId: string, key = periodKey(todayUtc())): Promise<Result<{ id: string; label: string; undoId?: string }>> {
  const plan = await prisma.clientCarePlan.findFirst({
    where: { id: carePlanId, client: { workspaceId: ctx.workspaceId } },
    select: { id: true, name: true, currency: true, monthlyPrice: true, foundingRate: true, foundingEndsOn: true, regularPrice: true, status: true, agreementId: true, clientId: true, client: { select: { leadId: true } } },
  });
  if (!plan) return fail("Care plan not found.");
  if (plan.status !== "active") return fail("This care plan has ended.");
  const dup = await prisma.invoice.findFirst({ where: { carePlanId, periodKey: key, status: { not: "void" } }, select: { id: true } });
  if (dup) return fail("There is already an invoice for this plan and month.");
  // A voided one for the same period blocks the unique key: free it.
  await prisma.invoice.updateMany({ where: { carePlanId, periodKey: key, status: "void" }, data: { periodKey: null } });
  const { start } = periodBounds(key);
  const price = priceOn(plan, start);
  return insert(ctx, {
    leadId: plan.client.leadId, clientId: plan.clientId, carePlanId, agreementId: plan.agreementId, kind: "care", currency: plan.currency, periodKey: key,
    lines: [{ description: `${plan.name} - ${periodLabel(key)}`, quantity: 1, unitPrice: price }],
  });
}

/** Missing care invoices for the month, for every active plan. Idempotent. */
export async function generateCareInvoices(ctx: Ctx, key = periodKey(todayUtc())): Promise<Result<{ created: number; skipped: number }>> {
  const plans = await prisma.clientCarePlan.findMany({
    where: { status: "active", client: { workspaceId: ctx.workspaceId, status: "active" } },
    select: { id: true, status: true, startedOn: true },
  });
  const existing = await prisma.invoice.findMany({ where: { workspaceId: ctx.workspaceId, periodKey: key }, select: { carePlanId: true, periodKey: true, status: true } });
  const todo = plansNeedingCareInvoice(plans, existing, key);
  let created = 0;
  for (const p of todo) {
    const r = await createCareInvoice({ ...ctx, by: undefined }, p.id, key);
    if (r.ok) created++;
  }
  return { ok: true, data: { created, skipped: plans.length - created } };
}

async function loadForWrite(ctx: Ctx, id: string) {
  return prisma.invoice.findFirst({ where: { id, workspaceId: ctx.workspaceId }, include: { lead: { select: { ownerId: true } }, payments: { select: { id: true } } } });
}

export async function updateDraft(
  ctx: Ctx,
  id: string,
  input: { lines?: LineInput[]; issuedOn?: string | null; dueOn?: string | null; notes?: string | null; currency?: string },
): Promise<Result<null>> {
  const inv = await loadForWrite(ctx, id);
  if (!inv) return fail("Invoice not found.");
  if (!isInvoiceEditable(inv.status)) return fail("Only drafts can be edited.");
  const data: Prisma.InvoiceUpdateInput = {};
  if (input.issuedOn !== undefined) data.issuedOn = parseDay(input.issuedOn) ?? inv.issuedOn;
  if (input.dueOn !== undefined) data.dueOn = parseDay(input.dueOn) ?? inv.dueOn;
  if (input.notes !== undefined) data.notes = input.notes?.trim().slice(0, 2000) || null;
  if (input.currency) {
    if (!(INVOICE_CURRENCIES as readonly string[]).includes(input.currency)) return fail("Unsupported currency.");
    data.currency = input.currency;
  }
  const issued = (data.issuedOn as Date | undefined) ?? inv.issuedOn;
  const due = (data.dueOn as Date | undefined) ?? inv.dueOn;
  if (due < issued) return fail("The due date can't be before the issue date.");
  if (input.lines) {
    const c = cleanLines(input.lines);
    if (!c.ok) return fail(c.error);
    await prisma.$transaction([
      prisma.invoiceLine.deleteMany({ where: { invoiceId: id } }),
      prisma.invoice.update({ where: { id }, data: { ...data, lines: { create: c.lines.map((l, i) => ({ ...l, position: i })) } } }),
    ]);
  } else {
    await prisma.invoice.update({ where: { id }, data });
  }
  revalidate(inv.leadId, id);
  return { ok: true, data: null };
}

export async function setInvoiceStatus(ctx: Ctx, id: string, to: "issued" | "void"): Promise<Result<null>> {
  const inv = await loadForWrite(ctx, id);
  if (!inv) return fail("Invoice not found.");
  if (!canIssueInvoice(ctx, inv.lead)) return fail("Only an admin or the lead's owner can issue or void invoices.");
  if (to === "issued" && inv.status !== "draft") return fail("Only drafts can be issued.");
  if (to === "void") {
    if (inv.status === "void") return fail("Already void.");
    if (inv.payments.length) return fail("Remove or move its payments before voiding.");
  }
  await prisma.invoice.update({ where: { id }, data: { status: to, ...(to === "issued" ? { issuedOn: inv.issuedOn > todayUtc() ? inv.issuedOn : todayUtc() } : {}) } });
  if (to === "issued" && inv.dueOn < todayUtc()) await prisma.invoice.update({ where: { id }, data: { dueOn: addDaysUtc(todayUtc(), DUE_DAYS) } });
  revalidate(inv.leadId, id);
  return { ok: true, data: null };
}

export async function deleteDraft(ctx: Ctx, id: string): Promise<Result<{ leadId: string }>> {
  const inv = await loadForWrite(ctx, id);
  if (!inv) return fail("Invoice not found.");
  if (inv.status !== "draft") return fail("Only drafts can be deleted. Void it instead.");
  await prisma.invoice.delete({ where: { id } });
  revalidate(inv.leadId);
  return { ok: true, data: { leadId: inv.leadId } };
}
