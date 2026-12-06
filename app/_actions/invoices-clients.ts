"use server";

import { getCurrentSession } from "@/lib/auth/session";
import * as clients from "@/lib/clients/service";
import * as invoices from "@/lib/invoices/service";
import * as payments from "@/lib/payments/service";
import type { LineInput } from "@/lib/invoices/logic";
import type { PaymentInput } from "@/lib/payments/logic";

// Thin wrappers: the rules live in lib/invoices and lib/clients.

async function ctx() {
  const s = await getCurrentSession();
  return { workspaceId: s.workspaceId, userId: s.userId, role: s.role };
}

type R<T> = { ok: true; data: T } | { ok: false; error: string };
const safe = async <T,>(fn: () => Promise<R<T>>): Promise<R<T>> => {
  try {
    return await fn();
  } catch (e) {
    console.error("[invoices-clients]", e);
    return { ok: false, error: "Something went wrong. Try again." };
  }
};

export async function setUpClientAction(leadId: string, input: { startedOn?: string; notes?: string | null; plans?: clients.PlanInput[] }) {
  return safe(async () => clients.setUpClient(await ctx(), leadId, input));
}
export async function updateClientAction(clientId: string, input: { status?: string; notes?: string | null }) {
  return safe(async () => clients.updateClient(await ctx(), clientId, input));
}
export async function savePlanAction(clientId: string, planId: string | null, input: clients.PlanInput) {
  return safe(async () => clients.savePlan(await ctx(), clientId, planId, input));
}
export async function logContentUpdateAction(carePlanId: string, input: { description?: string; requestedOn?: string | null; done?: boolean }) {
  return safe(async () => clients.logContentUpdate(await ctx(), carePlanId, input));
}
export async function setUpdateDoneAction(requestId: string, done: boolean) {
  return safe(async () => clients.setUpdateDone(await ctx(), requestId, done));
}
export async function deleteUpdateAction(requestId: string) {
  return safe(async () => clients.deleteUpdate(await ctx(), requestId));
}

export async function createInvoiceAction(input: { leadId: string; kind: "deposit" | "balance" | "other"; currency: string; lines: LineInput[]; dueOn?: string | null; notes?: string | null }) {
  return safe(async () => invoices.createInvoice(await ctx(), input));
}
export async function createDealInvoiceAction(leadId: string, kind: "deposit" | "balance", opts: { proposalId?: string | null; agreementId?: string | null } = {}) {
  return safe(async () => invoices.createFromDeal(await ctx(), leadId, kind, opts));
}
export async function createCareInvoiceAction(carePlanId: string) {
  return safe(async () => invoices.createCareInvoice(await ctx(), carePlanId));
}
export async function generateCareInvoicesAction() {
  return safe(async () => invoices.generateCareInvoices(await ctx()));
}
export async function updateInvoiceAction(id: string, input: { lines?: LineInput[]; issuedOn?: string | null; dueOn?: string | null; notes?: string | null }) {
  return safe(async () => invoices.updateDraft(await ctx(), id, input));
}
export async function setInvoiceStatusAction(id: string, to: "issued" | "void") {
  return safe(async () => invoices.setInvoiceStatus(await ctx(), id, to));
}
export async function deleteInvoiceAction(id: string) {
  return safe(async () => invoices.deleteDraft(await ctx(), id));
}
export async function recordInvoicePaymentAction(leadId: string, invoiceId: string, input: PaymentInput) {
  return safe(async () => payments.recordPayment(await ctx(), leadId, { ...input, invoiceId }));
}
