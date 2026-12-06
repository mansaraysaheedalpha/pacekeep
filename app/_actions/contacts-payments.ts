"use server";

import { getCurrentSession } from "@/lib/auth/session";
import * as contacts from "@/lib/contacts/service";
import * as payments from "@/lib/payments/service";
import type { ContactInput } from "@/lib/contacts/logic";
import type { PaymentInput } from "@/lib/payments/logic";

// Thin wrappers: the rules live in lib/contacts and lib/payments.

async function ctx() {
  const s = await getCurrentSession();
  return { workspaceId: s.workspaceId, userId: s.userId, role: s.role };
}

type R<T> = { ok: true; data: T } | { ok: false; error: string };
const safe = async <T,>(fn: () => Promise<R<T>>): Promise<R<T>> => {
  try {
    return await fn();
  } catch (e) {
    console.error("[contacts-payments]", e);
    return { ok: false, error: "Something went wrong. Try again." };
  }
};

export async function saveContactAction(leadId: string, contactId: string | null, input: ContactInput, makePrimary = false) {
  return safe(async () => contacts.saveContact(await ctx(), leadId, contactId, input, { makePrimary }));
}
export async function setPrimaryContactAction(contactId: string) {
  return safe(async () => contacts.setPrimaryContact(await ctx(), contactId));
}
export async function removeContactAction(contactId: string) {
  return safe(async () => contacts.removeContact(await ctx(), contactId));
}

export async function recordPaymentAction(leadId: string, input: PaymentInput) {
  return safe(async () => payments.recordPayment(await ctx(), leadId, input));
}
export async function updatePaymentAction(id: string, input: PaymentInput) {
  return safe(async () => payments.updatePayment(await ctx(), id, input));
}
export async function deletePaymentAction(id: string) {
  return safe(async () => payments.deletePayment(await ctx(), id));
}
