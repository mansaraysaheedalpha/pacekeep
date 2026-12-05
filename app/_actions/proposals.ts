"use server";

import { getCurrentSession } from "@/lib/auth/session";
import * as svc from "@/lib/proposals/service";
import type { Sections } from "@/lib/proposals/logic";

// Thin wrappers: the rules live in lib/proposals/service.ts.

async function ctx(): Promise<svc.Ctx> {
  const s = await getCurrentSession();
  return { workspaceId: s.workspaceId, userId: s.userId, role: s.role };
}

const safe = async <T,>(fn: () => Promise<svc.Result<T>>): Promise<svc.Result<T>> => {
  try {
    return await fn();
  } catch (e) {
    console.error("[proposals]", e);
    return { ok: false, error: "Something went wrong. Try again." };
  }
};

export async function createProposalAction(leadId: string, currency?: string) {
  return safe(async () => svc.createProposal(await ctx(), leadId, { currency }));
}
export async function updateProposalAction(id: string, patch: { sections?: Sections; currency?: string; validUntil?: string | null }) {
  return safe(async () => svc.updateProposal(await ctx(), id, patch));
}
export async function addProposalItemAction(id: string, packageId: string, rate: number | null) {
  return safe(async () => svc.addItem(await ctx(), id, packageId, rate));
}
export async function updateProposalItemAction(itemId: string, patch: { unitPrice?: number; quantity?: number; reason?: string | null }) {
  return safe(async () => svc.updateItem(await ctx(), itemId, patch));
}
export async function removeProposalItemAction(itemId: string) {
  return safe(async () => svc.removeItem(await ctx(), itemId));
}
export async function decideDiscountAction(itemId: string, approve: boolean) {
  return safe(async () => svc.decideDiscount(await ctx(), itemId, approve));
}
export async function setProposalStatusAction(id: string, to: "sent" | "accepted" | "declined" | "expired", opts: { reason?: string | null; markWon?: boolean } = {}) {
  return safe(async () => svc.setStatus(await ctx(), id, to, opts));
}
export async function newProposalVersionAction(id: string) {
  return safe(async () => svc.newVersion(await ctx(), id));
}
export async function setProposalSharingAction(id: string, mode: "on" | "off" | "reset") {
  return safe(async () => svc.setSharing(await ctx(), id, mode));
}
