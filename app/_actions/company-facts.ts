"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { FACT_CATEGORY_KEYS } from "@/lib/company-facts";

function revalidateKnowledge() {
  revalidatePath("/settings/company-facts");
  revalidatePath("/marketing/strategy");
}

// Company facts are read by everyone in the workspace and by its AI
// agents; only workspace admins change them.

type Result<T> = { ok: true; data: T } | { ok: false; error: string };
const DAY_MS = 24 * 60 * 60 * 1000;

const reviewInDays = z.number().int().min(1).max(730).nullable();

const saveSchema = z.object({
  id: z.string().trim().optional(),
  category: z.enum(FACT_CATEGORY_KEYS),
  title: z.string().trim().min(1, "Give it a short title.").max(120, "Keep the title under 120 characters."),
  body: z.string().trim().min(1, "Write the fact.").max(4000, "Keep it under 4,000 characters."),
  reviewInDays,
});

export type SaveCompanyFactInput = z.input<typeof saveSchema>;

async function requireAdmin() {
  const session = await getCurrentSession();
  if (session.role !== "admin") return null;
  return session;
}

export async function saveCompanyFactAction(raw: SaveCompanyFactInput): Promise<Result<{ id: string }>> {
  const session = await requireAdmin();
  if (!session) return { ok: false, error: "Only workspace admins can edit company facts." };
  const parsed = saveSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the fact." };
  const d = parsed.data;
  const data = {
    category: d.category,
    title: d.title,
    body: d.body,
    reviewBy: d.reviewInDays ? new Date(Date.now() + d.reviewInDays * DAY_MS) : null,
    updatedById: session.userId,
  };
  let id: string;
  if (d.id) {
    const res = await prisma.companyFact.updateMany({ where: { id: d.id, workspaceId: session.workspaceId }, data });
    if (res.count === 0) return { ok: false, error: "That fact no longer exists." };
    id = d.id;
  } else {
    const count = await prisma.companyFact.count({ where: { workspaceId: session.workspaceId } });
    if (count >= 300) return { ok: false, error: "That's the limit of 300 facts. Combine or remove some first." };
    id = (await prisma.companyFact.create({ data: { ...data, workspaceId: session.workspaceId }, select: { id: true } })).id;
  }
  revalidateKnowledge();
  revalidatePath("/");
  return { ok: true, data: { id } };
}

// "Still true": pushes the review date out again without changing the text.
export async function confirmCompanyFactAction(raw: { id: string; reviewInDays: number }): Promise<Result<null>> {
  const session = await requireAdmin();
  if (!session) return { ok: false, error: "Only workspace admins can edit company facts." };
  const parsed = z.object({ id: z.string().min(1), reviewInDays: z.number().int().min(1).max(730) }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const res = await prisma.companyFact.updateMany({
    where: { id: parsed.data.id, workspaceId: session.workspaceId },
    data: { reviewBy: new Date(Date.now() + parsed.data.reviewInDays * DAY_MS), updatedById: session.userId },
  });
  if (res.count === 0) return { ok: false, error: "That fact no longer exists." };
  revalidateKnowledge();
  revalidatePath("/");
  return { ok: true, data: null };
}

export async function deleteCompanyFactAction(raw: { id: string }): Promise<Result<null>> {
  const session = await requireAdmin();
  if (!session) return { ok: false, error: "Only workspace admins can edit company facts." };
  await prisma.companyFact.deleteMany({ where: { id: String(raw.id), workspaceId: session.workspaceId } });
  revalidateKnowledge();
  revalidatePath("/");
  return { ok: true, data: null };
}
