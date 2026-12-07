import { z } from "zod";
import { CAMPAIGN_CHANNELS, CAMPAIGN_STATUSES, type CampaignChannel } from "./logic";

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => text(max).nullish().transform((value) => value || null);
const id = text(100).min(1);
const date = z.iso.date().or(z.literal("")).nullish()
  .transform((day) => day ? new Date(`${day}T00:00:00Z`) : null);
const currency = optionalText(3).transform((value) => value?.toUpperCase() ?? null)
  .refine((value) => value === null || /^[A-Z]{3}$/.test(value), "Enter a three-letter currency code.");

export const campaignSchema = z.object({
  id: id.optional(),
  name: text(160).min(1, "Enter a campaign name."),
  objective: text(1000).min(1, "Enter the campaign objective."),
  status: z.enum(CAMPAIGN_STATUSES),
  ownerId: id,
  targetId: optionalText(100),
  marketingPlanId: optionalText(100).optional(),
  audienceIds: z.array(id).max(100).transform((ids) => [...new Set(ids)]).optional(),
  startsOn: date,
  endsOn: date,
  budgetAmount: z.number().int().min(0).max(2_147_483_647).nullable(),
  budgetCurrency: currency,
  audience: optionalText(2000),
  message: optionalText(2000),
  offer: optionalText(2000),
  callToAction: optionalText(2000),
  successMeasure: optionalText(2000),
}).refine(({ startsOn, endsOn }) => !startsOn || !endsOn || endsOn >= startsOn, "The end date must be on or after the start date.")
  .refine(({ budgetAmount, budgetCurrency }) => (budgetAmount === null) === (budgetCurrency === null),
    "Enter both a budget amount and currency, or leave both blank.");

export function destinationWebsite(value: string): string {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Use an HTTP or HTTPS website URL.");
  }
  url.search = "";
  url.hash = "";
  return url.toString();
}

const campaignTag = text(160).refine(
  (value) => !/[@\r\n]|\b\d{7,}\b/.test(value),
  "Use campaign labels in UTMs and leave out personal information.",
);

export const campaignLinkSchema = z.object({
  campaignId: id,
  label: text(160).min(1, "Enter a label for this link."),
  channel: z.enum(Object.keys(CAMPAIGN_CHANNELS) as [CampaignChannel, ...CampaignChannel[]]),
  destinationUrl: text(2000).transform((value, ctx) => {
    try {
      return destinationWebsite(value);
    } catch {
      ctx.addIssue({ code: "custom", message: "Enter a valid HTTP or HTTPS destination URL." });
      return z.NEVER;
    }
  }),
  utmSource: campaignTag.pipe(z.string().min(1, "Enter a UTM source.")),
  utmMedium: campaignTag.pipe(z.string().min(1, "Enter a UTM medium.")),
  utmCampaign: campaignTag.pipe(z.string().min(1, "Enter a UTM campaign.")),
  utmContent: campaignTag.nullish().transform((value) => value || null),
});

export const attributionChangeSchema = z.object({
  leadId: id,
  campaignId: id.nullable(),
  reason: text(1000).min(1, "Enter a reason for changing attribution."),
});
