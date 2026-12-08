import { z } from "zod";

export const LOGO_ROLES = ["primary", "secondary", "icon", "light", "dark", "other"] as const;
export const COLOUR_ROLES = ["primary", "secondary", "accent", "text", "background"] as const;
const line = z.string().trim().min(1).max(100);
const notes = z.string().trim().max(2000);
export const brandRules = z.object({
  colours: z.array(z.object({ name: line, hex: z.string().regex(/^#[0-9a-f]{6}$/i), role: z.enum(COLOUR_ROLES) })).max(20),
  fonts: z.array(z.object({ name: line, role: line, usage: notes })).max(20),
  tone: notes,
  use: z.array(line).max(30),
  avoid: z.array(line).max(30),
  dos: z.array(line).max(30),
  donts: z.array(line).max(30),
  claims: z.array(z.object({ text: z.string().trim().min(1).max(300), source: z.string().trim().min(1).max(500) })).max(30),
});
export const brandInput = brandRules.extend({
  files: z.array(z.object({ assetId: z.uuid(), role: z.enum(LOGO_ROLES), usage: notes })).max(25)
    .refine((files) => new Set(files.filter((file) => file.role !== "other").map((file) => file.role)).size === files.filter((file) => file.role !== "other").length, "Choose one logo per role."),
});
export type BrandRules = z.infer<typeof brandRules>;
export type BrandInput = z.infer<typeof brandInput>;
export const EMPTY_BRAND: BrandInput = { colours: [], fonts: [], tone: "", use: [], avoid: [], dos: [], donts: [], claims: [], files: [] };
export const BRAND_CITATION = "/marketing/brand";

export function verifyDraftClaims(claims: string[], approved: BrandRules["claims"]) {
  const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
  return claims.map((text) => {
    const match = approved.find((claim) => normalize(claim.text) === normalize(text));
    return { text, source: match?.source ?? null, needsVerification: !match };
  });
}
