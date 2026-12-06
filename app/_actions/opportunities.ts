"use server";

import { getCurrentSession } from "@/lib/auth/session";
import * as svc from "@/lib/opportunities/service";

// Thin wrappers: the rules live in lib/opportunities/service.ts.

async function ctx(): Promise<svc.Ctx> {
  const s = await getCurrentSession();
  return { workspaceId: s.workspaceId, userId: s.userId, role: s.role };
}

const safe = async <T,>(fn: () => Promise<svc.Result<T>>): Promise<svc.Result<T>> => {
  try {
    return await fn();
  } catch (e) {
    console.error("[opportunities]", e);
    return { ok: false, error: "Something went wrong. Try again." };
  }
};

export async function saveOpportunityAction(id: string | null, input: svc.OppInput) {
  return safe(async () => svc.saveOpportunity(await ctx(), id, input));
}
export async function setOpportunityStatusAction(id: string, to: string) {
  return safe(async () => svc.setOpportunityStatus(await ctx(), id, to));
}
export async function deleteOpportunityAction(id: string) {
  return safe(async () => svc.deleteOpportunity(await ctx(), id));
}
export async function saveExperimentAction(id: string | null, input: svc.ExpInput) {
  return safe(async () => svc.saveExperiment(await ctx(), id, input));
}
export async function deleteExperimentAction(id: string) {
  return safe(async () => svc.deleteExperiment(await ctx(), id));
}
