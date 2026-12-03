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
});
export type LogLeadActivityInput = z.input<typeof logLeadActivitySchema>;

export const deleteLeadSchema = z.object({ id: z.string().min(1) });
