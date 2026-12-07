"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { campaignLinkSchema, campaignSchema } from "@/lib/marketing/schemas";
import { changeAttribution, createCampaignLink, deleteCampaign, deleteCampaignLink, saveCampaign } from "@/lib/marketing/service";

const removalSchema = z.object({
  campaignId: z.string().min(1).max(100),
  linkId: z.string().min(1).max(100).optional(),
  confirmed: z.literal(true),
});

export async function deleteMarketingAction(raw: unknown) {
  const session = await getCurrentSession();
  const parsed = removalSchema.safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: "Confirm the item before deleting." };
  const { campaignId, linkId } = parsed.data;
  const result = linkId ? await deleteCampaignLink(session, campaignId, linkId) : await deleteCampaign(session, campaignId);
  if (result.ok) {
    revalidatePath("/marketing");
    revalidatePath(`/marketing/campaigns/${campaignId}`);
    revalidatePath("/crm/[id]", "page");
  }
  return result;
}

export async function saveCampaignAction(raw: unknown) {
  const session = await getCurrentSession();
  const parsed = campaignSchema.safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0].message };
  const result = await saveCampaign(session, parsed.data);
  if (result.ok) {
    revalidatePath("/marketing");
    revalidatePath("/marketing/strategy/[id]", "page");
    revalidatePath(`/marketing/campaigns/${result.data.id}`);
  }
  return result;
}

export async function createCampaignLinkAction(raw: unknown) {
  const session = await getCurrentSession();
  const parsed = campaignLinkSchema.safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0].message };
  const result = await createCampaignLink(session, parsed.data);
  if (result.ok) revalidatePath(`/marketing/campaigns/${parsed.data.campaignId}`);
  return result;
}

export async function changeAttributionAction(raw: { leadId: string; campaignId: string | null; reason: string }) {
  const session = await getCurrentSession();
  const result = await changeAttribution(session, raw);
  if (result.ok) {
    revalidatePath(`/crm/${raw.leadId}`);
    revalidatePath("/marketing");
    revalidatePath("/marketing/campaigns/[id]", "page");
  }
  return result;
}
