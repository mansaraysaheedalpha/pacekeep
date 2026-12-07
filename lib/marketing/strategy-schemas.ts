import { z } from "zod";
import { CAMPAIGN_CHANNELS, type CampaignChannel } from "./logic";

export const PLAN_STATUSES = ["draft", "active", "completed", "archived"] as const;
const text = (max: number) => z.string().trim().max(max);
const id = text(100).min(1);
const saveId = z.union([id, z.literal("")]).transform((value) => value || null);
const list = text(3000).transform((value) => [...new Set(value.split(/[,\r\n]+/).map((item) => item.trim()).filter(Boolean))])
  .pipe(z.array(text(120).min(1)).max(50));
const date = z.iso.date().transform((value) => new Date(value + "T00:00:00Z"));
const budget = z.union([z.literal("").transform(() => null), z.string().regex(/^\d+$/)
  .transform(Number).pipe(z.number().int().min(0).max(2_147_483_647))]);
const currency = text(3).transform((value) => value.toUpperCase())
  .refine((value) => value === "" || /^[A-Z]{3}$/.test(value));

export const strategyCommandSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("savePlan"), id: saveId, name: text(160).min(1), periodStart: date, periodEnd: date,
    status: z.enum(PLAN_STATUSES), objectives: text(5000), positioning: text(5000),
    channels: z.array(z.enum(Object.keys(CAMPAIGN_CHANNELS) as [CampaignChannel, ...CampaignChannel[]]))
      .max(Object.keys(CAMPAIGN_CHANNELS).length).transform((items) => [...new Set(items)]),
    budgetAmount: budget, budgetCurrency: currency, ownerId: id,
    projectIds: z.array(id).max(100).transform((items) => [...new Set(items)]),
  }).refine(({ periodStart, periodEnd }) => periodEnd >= periodStart, "The end date must be on or after the start date."),
  z.object({
    kind: z.literal("saveAudience"), id: saveId, name: text(160).min(1), industries: list, locations: list,
    businessSize: text(200), decisionMaker: text(200), needs: text(4000), notes: text(4000),
  }),
  z.object({
    kind: z.enum(["archivePlan", "archiveAudience", "deletePlan", "deleteAudience"]), id,
    confirmed: z.literal("yes"),
  }),
]);
