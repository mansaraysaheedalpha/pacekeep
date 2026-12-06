"use server";

import { getCurrentSession } from "@/lib/auth/session";
import * as svc from "@/lib/agreements/service";
import type { Clause } from "@/lib/agreements/logic";

// Thin wrappers: the rules live in lib/agreements/service.ts.

async function ctx(): Promise<svc.Ctx> {
  const s = await getCurrentSession();
  return { workspaceId: s.workspaceId, userId: s.userId, role: s.role };
}

const safe = async <T,>(fn: () => Promise<svc.Result<T>>): Promise<svc.Result<T>> => {
  try {
    return await fn();
  } catch (e) {
    console.error("[agreements]", e);
    return { ok: false, error: "Something went wrong. Try again." };
  }
};

export async function createAgreementAction(proposalId: string, templateId: string, effectiveDate?: string | null) {
  return safe(async () => svc.createAgreement(await ctx(), proposalId, templateId, { effectiveDate }));
}
export async function updateAgreementAction(id: string, patch: svc.AgreementPatch) {
  return safe(async () => svc.updateAgreement(await ctx(), id, patch));
}
export async function setAgreementStatusAction(
  id: string,
  to: "sent" | "signed" | "cancelled",
  opts: { reason?: string | null; noCopy?: boolean; note?: string | null; markWon?: boolean } = {},
) {
  return safe(async () => svc.setAgreementStatus(await ctx(), id, to, opts));
}
export async function removeSignedCopyAction(id: string) {
  return safe(async () => svc.removeSignedCopy(await ctx(), id));
}

// Templates (admins only; enforced in the service).
export async function createAgreementTemplateAction(fromDefault: boolean, name?: string) {
  return safe(async () => svc.createTemplate(await ctx(), { fromDefault, name }));
}
export async function saveAgreementTemplateAction(id: string, patch: { name?: string; clauses?: Clause[] }) {
  return safe(async () => svc.saveTemplateDraft(await ctx(), id, patch));
}
export async function publishAgreementTemplateAction(id: string) {
  return safe(async () => svc.publishTemplate(await ctx(), id));
}
export async function newAgreementTemplateVersionAction(id: string) {
  return safe(async () => svc.newTemplateVersion(await ctx(), id));
}
export async function archiveAgreementTemplateAction(id: string) {
  return safe(async () => svc.archiveTemplate(await ctx(), id));
}
