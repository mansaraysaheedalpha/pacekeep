import { z } from "zod";
import { verifyDraftClaims, type BrandRules } from "./brand-logic";

export const draftOutput = z.object({
  title: z.string().trim().min(1).max(160),
  lines: z.array(z.object({ text: z.string().trim().min(1).max(600), claim: z.boolean() })).min(1).max(15),
  requestedClaims: z.array(z.string().trim().min(1).max(600)).max(15),
});
export const draftAudit = z.object({ claimLines: z.array(z.number().int().min(0)).max(15), titleHasClaim: z.boolean() });

export function screenContentDraft(draft: z.infer<typeof draftOutput>, audit: z.infer<typeof draftAudit>, approved: BrandRules["claims"]) {
  const audits = new Set(audit.claimLines);
  const claims = new Set(draft.requestedClaims);
  const body: string[] = [];
  for (const [index, line] of draft.lines.entries()) {
    if (!line.claim && !audits.has(index)) { body.push(line.text); continue; }
    const [result] = verifyDraftClaims([line.text], approved);
    claims.add(line.text);
    if (!result.needsVerification) body.push(line.text);
  }
  let title = draft.title;
  if (audit.titleHasClaim) {
    claims.add(title);
    if (verifyDraftClaims([title], approved)[0].needsVerification) title = "Marketing draft";
  }
  return { title, body: body.join("\n\n"), claims: verifyDraftClaims([...claims], approved) };
}
