import "server-only";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/db/prisma";
import { canDeletePayment, cleanPayment, paymentText, type PaymentInput, type PaymentMethod } from "@/lib/payments/logic";

// Payments received from clients. Any member can record or edit one;
// deleting is for admins, the person who recorded it, or the lead's owner.

export type Ctx = { workspaceId: string; userId: string; role: string; by?: "assistant" };
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const fail = (error: string) => ({ ok: false as const, error });

function json(o: Record<string, unknown>) {
  return JSON.parse(JSON.stringify(o, (_k, v) => (v instanceof Date ? v.toISOString() : v)));
}

function revalidate(leadId: string) {
  revalidatePath(`/crm/${leadId}`);
  revalidatePath("/crm", "layout");
}

export async function listPayments(workspaceId: string, leadId: string) {
  return prisma.payment.findMany({
    where: { workspaceId, leadId },
    orderBy: [{ receivedOn: "desc" }, { createdAt: "desc" }],
    select: {
      id: true, amount: true, currency: true, receivedOn: true, method: true, reference: true, note: true,
      proposalId: true, agreementId: true, invoiceId: true, recordedBy: true, recorder: { select: { name: true } },
    },
  });
}

// Linked proposal/agreement must belong to the same lead.
async function checkLinks(ctx: Ctx, leadId: string, v: { proposalId: string | null; agreementId: string | null; invoiceId?: string | null; currency?: string }) {
  if (v.invoiceId) {
    const inv = await prisma.invoice.findFirst({ where: { id: v.invoiceId, leadId, workspaceId: ctx.workspaceId }, select: { status: true, currency: true } });
    if (!inv) return "That invoice isn't on this lead.";
    if (inv.status !== "issued") return "Only issued invoices can take payments.";
    if (v.currency && inv.currency !== v.currency) return `That invoice is in ${inv.currency}.`;
  }
  if (v.proposalId && !(await prisma.proposal.findFirst({ where: { id: v.proposalId, leadId, workspaceId: ctx.workspaceId }, select: { id: true } }))) {
    return "That proposal isn't on this lead.";
  }
  if (v.agreementId && !(await prisma.agreement.findFirst({ where: { id: v.agreementId, leadId, workspaceId: ctx.workspaceId }, select: { id: true } }))) {
    return "That agreement isn't on this lead.";
  }
  return null;
}

export async function recordPayment(ctx: Ctx, leadId: string, input: PaymentInput): Promise<Result<{ id: string; undoId?: string; text: string }>> {
  const c = cleanPayment(input);
  if (!c.ok) return fail(c.error);
  const lead = await prisma.lead.findFirst({ where: { id: leadId, workspaceId: ctx.workspaceId }, select: { id: true, company: true } });
  if (!lead) return fail("Lead not found.");
  const bad = await checkLinks(ctx, leadId, c.value);
  if (bad) return fail(bad);
  const text = paymentText(c.value);
  const { payment, activity } = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.create({
      data: { ...c.value, workspaceId: ctx.workspaceId, leadId, recordedBy: ctx.userId },
      select: { id: true },
    });
    const activity = await tx.leadActivity.create({
      data: {
        leadId, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "note", body: text,
        payload: { type: "payment", paymentId: payment.id, amount: c.value.amount, currency: c.value.currency, method: c.value.method, by: ctx.by ?? "user" },
      },
      select: { id: true },
    });
    return { payment, activity };
  });
  let undoId: string | undefined;
  if (ctx.by === "assistant") {
    const a = await prisma.assistantAction.create({
      data: {
        workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "payment_recorded",
        label: `Recorded ${c.value.currency} ${c.value.amount.toLocaleString("en-US")} from ${lead.company}`,
        targetId: payment.id, before: {}, after: json({ activityId: activity.id, leadId }),
      },
      select: { id: true },
    });
    undoId = a.id;
  }
  revalidate(leadId);
  if (c.value.invoiceId) revalidatePath(`/crm/invoices/${c.value.invoiceId}`);
  return { ok: true, data: { id: payment.id, undoId, text } };
}

export async function updatePayment(ctx: Ctx, id: string, input: PaymentInput): Promise<Result<null>> {
  const p = await prisma.payment.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { id: true, leadId: true } });
  if (!p) return fail("Payment not found.");
  const c = cleanPayment(input);
  if (!c.ok) return fail(c.error);
  const bad = await checkLinks(ctx, p.leadId, c.value);
  if (bad) return fail(bad);
  // Keep the invoice link unless the caller says otherwise.
  const { invoiceId, ...rest } = c.value;
  await prisma.payment.update({ where: { id }, data: "invoiceId" in input ? { ...rest, invoiceId } : rest });
  revalidate(p.leadId);
  return { ok: true, data: null };
}

export async function deletePayment(ctx: Ctx, id: string): Promise<Result<null>> {
  const p = await prisma.payment.findFirst({
    where: { id, workspaceId: ctx.workspaceId },
    select: { id: true, leadId: true, recordedBy: true, amount: true, currency: true, method: true, receivedOn: true, lead: { select: { ownerId: true } } },
  });
  if (!p) return fail("Payment not found.");
  if (!canDeletePayment(ctx, p, p.lead)) return fail("Only an admin, the lead's owner or whoever recorded it can delete this payment.");
  await prisma.$transaction([
    prisma.payment.delete({ where: { id } }),
    prisma.leadActivity.create({
      data: {
        leadId: p.leadId, workspaceId: ctx.workspaceId, userId: ctx.userId, kind: "note",
        body: `Payment deleted: ${p.currency} ${p.amount.toLocaleString("en-US")} (${p.method as PaymentMethod}, ${p.receivedOn.toISOString().slice(0, 10)}).`,
        payload: { type: "payment_deleted", paymentId: id },
      },
    }),
  ]);
  revalidate(p.leadId);
  return { ok: true, data: null };
}
