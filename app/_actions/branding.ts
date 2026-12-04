"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v));

const brandingSchema = z.object({
  logo: z
    .string()
    .max(400_000, "Logo is too large. Use an image under 300 KB.")
    .refine((v) => v === "" || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v), "Logo must be a PNG, JPG or WebP image.")
    .transform((v) => (v === "" ? null : v)),
  legalName: opt(120),
  tagline: opt(160),
  address: opt(300),
  email: opt(160),
  phone: opt(60),
  website: opt(160),
  regNo: opt(80),
  color: z
    .string()
    .trim()
    .refine((v) => v === "" || /^#[0-9a-fA-F]{6}$/.test(v), "Colour must look like #0440A0.")
    .transform((v) => (v === "" ? null : v)),
  footer: opt(600),
  signatory: opt(160),
});

export type BrandingInput = z.input<typeof brandingSchema>;

export async function saveBrandingAction(
  raw: BrandingInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getCurrentSession();
  if (session.role !== "admin") {
    return { ok: false, error: "Only workspace admins can change quote branding." };
  }
  const parsed = brandingSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const data = parsed.data;
  await prisma.workspaceBranding.upsert({
    where: { workspaceId: session.workspaceId },
    create: { workspaceId: session.workspaceId, ...data },
    update: data,
  });
  revalidatePath("/settings/branding");
  revalidatePath("/crm/quotes", "layout");
  return { ok: true };
}
