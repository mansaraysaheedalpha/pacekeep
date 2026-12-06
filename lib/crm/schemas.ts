import { z } from "zod";

import { LEAD_STAGES, LOGGABLE_ACTIVITY } from "./constants";

// One schema, two places: the client forms validate with these and the
// server actions re-validate. Inputs are plain strings from forms; the
// action layer converts "" → null and dates → Date.

const optionalText = (max: number) =>
  z.string().trim().max(max, `Keep it under ${max} characters.`).optional();

export const leadFieldsSchema = z.object({
  company: z.string().trim().min(1, "Company is required.").max(200),
  contactName: optionalText(200),
  phone: optionalText(40),
  email: z
    .union([z.literal(""), z.string().trim().email("Enter a valid email.")])
    .optional(),
  industry: optionalText(100),
  source: optionalText(100),
  value: z
    .union([z.literal(""), z.string().regex(/^\d{1,9}$/, "Whole number only.")])
    .optional(),
  ownerId: z.string().optional(),
  nextFollowUpOn: z
    .union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)])
    .optional(),
  nextAction: optionalText(200),
  notes: optionalText(5000),
});
export type LeadFieldsInput = z.input<typeof leadFieldsSchema>;

export const updateLeadSchema = leadFieldsSchema.extend({
  id: z.string().min(1),
});
export type UpdateLeadInput = z.input<typeof updateLeadSchema>;

export const setLeadStageSchema = z.object({
  id: z.string().min(1),
  stage: z.enum(LEAD_STAGES),
  lostReason: optionalText(500),
});
export type SetLeadStageInput = z.input<typeof setLeadStageSchema>;

export const logLeadActivitySchema = z.object({
  id: z.string().min(1),
  kind: z.enum(LOGGABLE_ACTIVITY),
  body: z.string().trim().min(1, "Add a short note.").max(5000),
  nextFollowUpOn: z
    .union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)])
    .optional(),
  nextAction: optionalText(200),
});
export type LogLeadActivityInput = z.input<typeof logLeadActivitySchema>;

export const deleteLeadSchema = z.object({ id: z.string().min(1) });

// Bulk import: rows already mapped to lead fields on the client.
export const importLeadRowSchema = z.object({
  company: z.string().trim().min(1).max(200),
  contactName: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().max(200).optional(),
  industry: z.string().trim().max(100).optional(),
  source: z.string().trim().max(100).optional(),
  value: z.string().trim().max(20).optional(),
  notes: z.string().trim().max(5000).optional(),
});
export const importLeadsSchema = z.object({
  rows: z.array(importLeadRowSchema).min(1).max(1000),
  ownerId: z.string().optional(),
  skipDuplicates: z.boolean().default(true),
  // Where the rows came from, shown on each lead's timeline.
  via: z.enum(["csv", "quick_add"]).default("csv"),
});
export type ImportLeadsInput = z.input<typeof importLeadsSchema>;

export const servicePackageSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Name is required.").max(120),
  description: z.string().trim().max(1000).optional(),
  price: z.string().regex(/^\d{1,9}$/, "Whole number only."),
  unit: z.string().trim().max(40).optional(),
  currency: z.enum(["USD", "SLE", "EUR", "GBP"]).optional(),
  billing: z.enum(["one_off", "monthly"]).optional(),
  priceIsFrom: z.boolean().optional(),
  offerGroup: z.string().trim().max(60).optional(),
  offerLimit: z.string().regex(/^\d{0,4}$/, "Slots must be a whole number.").optional(),
  regularPrice: z.string().regex(/^\d{0,9}$/, "Whole number only.").optional(),
  regularAfterMonths: z.string().regex(/^\d{0,3}$/, "Whole number of months.").optional(),
});
export type ServicePackageInput = z.input<typeof servicePackageSchema>;

export const quoteSchema = z.object({
  leadId: z.string().min(1),
  currency: z.enum(["SLE", "USD", "EUR", "GBP"]),
  discount: z.number().int().min(0).max(999_999_999),
  taxPercent: z.number().int().min(0).max(100),
  validUntil: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
  notes: z.string().trim().max(3000).optional(),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(1, "Each line needs a description.").max(1000, "Keep each line under 1,000 characters."),
        quantity: z.number().int().min(1).max(100_000),
        unitPrice: z.number().int().min(0).max(999_999_999),
      }),
    )
    .min(1, "Add at least one line.")
    .max(50),
});
export type QuoteInput = z.input<typeof quoteSchema>;

export const setQuoteStatusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["draft", "sent", "accepted", "declined"]),
});
export type SetQuoteStatusInput = z.input<typeof setQuoteStatusSchema>;

export const startProjectSchema = z.object({
  leadId: z.string().min(1),
  teamId: z.string().min(1, "Choose a team."),
  title: z.string().trim().min(1).max(200),
  startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  durationDays: z.number().int().min(1).max(366),
  tasks: z
    .array(z.object({ title: z.string().trim().min(1).max(300), dayOffset: z.number().int().min(0).max(366) }))
    .max(50),
  assigneeUserIds: z.array(z.string().min(1)).max(20).default([]),
});
export type StartProjectInput = z.input<typeof startProjectSchema>;
