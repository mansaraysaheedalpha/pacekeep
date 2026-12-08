import { z } from "zod";
import { briefSpec } from "./platform-specs";

export const BRIEF_STATES = {
  draft: "Draft", ready: "Ready", in_progress: "In progress", delivered: "Delivered",
  accepted: "Accepted", changes_requested: "Changes requested",
} as const;
export type BriefStatus = keyof typeof BRIEF_STATES;
const status = z.enum(Object.keys(BRIEF_STATES) as BriefStatus[]);
const transitions: Record<BriefStatus, readonly BriefStatus[]> = {
  draft: ["ready"], ready: ["in_progress"], in_progress: ["delivered"],
  delivered: ["accepted", "changes_requested"], changes_requested: ["in_progress"], accepted: [],
};
export const briefNext = (current: BriefStatus) => transitions[current];

const id = z.string().min(1).max(100);
const text = z.string().trim().min(1).max(3000);
const url = z.url({ protocol: /^https$/ }).max(2000).refine((value) => {
  const link = new URL(value);
  return !link.username && !link.password;
}, "Use a public HTTPS link.");
export const briefInput = z.object({
  title: text.max(160), campaignId: id, audienceId: id, contentId: id.nullable(),
  objective: text, keyMessage: text, platform: id, format: id,
  logoRequired: z.boolean(), callToAction: z.string().trim().max(300), link: url.nullable(),
  referenceUrls: z.array(url).max(20), referenceIds: z.array(z.uuid()).max(20).transform((ids) => [...new Set(ids)]),
  applyBrand: z.boolean(), deadline: z.iso.date(), ownerId: id, assigneeId: id.nullable(),
}).refine(({ platform, format }) => Boolean(briefSpec(platform, format)), "Choose a valid platform and format.");

export const briefCommand = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("save"), id: id.nullable(), input: briefInput }),
  z.object({ kind: z.literal("delete"), id, confirm: z.literal(true) }),
  z.object({ kind: z.literal("deliverable"), id, assetId: z.uuid() }),
  z.object({ kind: z.literal("status"), id, previous: status, status, deliverableId: z.uuid().nullable(), attach: z.boolean().default(false) }),
]);
