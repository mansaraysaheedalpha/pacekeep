"use server";

import { revalidatePath } from "next/cache";

import { getCurrentSession } from "@/lib/auth/session";
import {
  generateInboundKey,
  revokeInboundKey,
  setInboundDefaultOwner,
} from "@/lib/inbound/service";

async function ctx() {
  const s = await getCurrentSession();
  return { workspaceId: s.workspaceId, userId: s.userId, role: s.role };
}

export async function generateInboundKeyAction() {
  const r = await generateInboundKey(await ctx());
  revalidatePath("/settings/integrations");
  return r;
}

export async function revokeInboundKeyAction(id: string) {
  const r = await revokeInboundKey(await ctx(), String(id));
  revalidatePath("/settings/integrations");
  return r;
}

export async function setInboundDefaultOwnerAction(ownerId: string | null) {
  const r = await setInboundDefaultOwner(await ctx(), ownerId ? String(ownerId) : null);
  revalidatePath("/settings/integrations");
  return r;
}
