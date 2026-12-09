// Pure rules for landing pages (Stage 4). No Prisma or server-only imports.
// The limits below are fixed by the shared website contract
// (docs/STAGE_4_LANDING_PAGES.md) and mirrored in the database.
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export { LANDING_LIMITS, DEFAULT_CTA_HREF, DEFAULT_CTA_LABEL, PUBLIC_SITE_ORIGIN } from "./limits";
import { LANDING_LIMITS, DEFAULT_CTA_HREF, DEFAULT_CTA_LABEL, PUBLIC_SITE_ORIGIN } from "./limits";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= LANDING_LIMITS.slug && SLUG_PATTERN.test(value);
}

// A site-relative path: starts with "/", never "//", at most 200 characters.
// Backslashes, whitespace and control characters are also refused because
// browsers can treat "/\\host" as another site.
export function isValidCtaHref(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= LANDING_LIMITS.ctaHref
    && value.startsWith("/") && !value.includes("//") && !/[\\\s\u0000-\u001f\u007f]/.test(value);
}

export function publicLandingUrl(slug: string) {
  return `${PUBLIC_SITE_ORIGIN}/lp/${slug}`;
}

// Constant-time bearer token check. Both values are hashed first so the
// buffers given to timingSafeEqual always have equal length and the token's
// length is not leaked.
export function bearerTokenMatches(header: string | null | undefined, expected: string | undefined) {
  if (!expected || !header) return false;
  const match = /^Bearer (.+)$/.exec(header);
  if (!match) return false;
  const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();
  return timingSafeEqual(digest(match[1]), digest(expected));
}

const normalise = (value: unknown) => typeof value === "string" ? value.replace(/\r\n?/g, "\n") : value;
const text = (max: number) => z.preprocess(normalise, z.string().trim().max(max));
const required = (max: number) => z.preprocess(normalise, z.string().trim().min(1).max(max));
const id = z.string().min(1).max(100);
const optionalId = z.union([id, z.literal("")]).transform((value) => value || null);

export const sectionSchema = z.object({
  heading: required(LANDING_LIMITS.sectionHeading),
  body: required(LANDING_LIMITS.sectionBody),
});

export const draftSchema = z.object({
  pageId: optionalId,
  campaignId: optionalId,
  slug: z.string().trim().toLowerCase().refine(isValidSlug, "Use lowercase letters, numbers and single hyphens, up to 80 characters."),
  title: required(LANDING_LIMITS.title),
  description: required(LANDING_LIMITS.description),
  headline: required(LANDING_LIMITS.headline),
  intro: text(LANDING_LIMITS.intro),
  ctaLabel: text(LANDING_LIMITS.ctaLabel).transform((value) => value || DEFAULT_CTA_LABEL),
  ctaHref: z.string().trim().transform((value) => value || DEFAULT_CTA_HREF)
    .refine(isValidCtaHref, "The button link must be a site path such as /contact."),
  sections: z.array(sectionSchema).max(LANDING_LIMITS.sections),
});

export const landingCommand = z.discriminatedUnion("kind", [
  draftSchema.extend({ kind: z.literal("save") }),
  z.object({ kind: z.literal("publish"), pageId: id }),
  z.object({ kind: z.literal("unpublish"), pageId: id }),
  z.object({ kind: z.literal("delete"), pageId: id, confirm: z.literal("yes") }),
]);
export type LandingCommand = z.infer<typeof landingCommand>;

export const adminLandingCommands = new Set<LandingCommand["kind"]>(["publish", "unpublish"]);

// Turns the parallel sectionHeading/sectionBody form fields into sections,
// dropping rows where both fields are blank.
export function sectionsFromForm(headings: unknown[], bodies: unknown[]) {
  const rows = [];
  for (let index = 0; index < Math.max(headings.length, bodies.length); index++) {
    const heading = typeof headings[index] === "string" ? headings[index] as string : "";
    const body = typeof bodies[index] === "string" ? bodies[index] as string : "";
    if (heading.trim() || body.trim()) rows.push({ heading, body });
  }
  return rows;
}

type Section = { position: number; heading: string; body: string };
export type DraftFields = {
  slug: string; title: string; description: string; headline: string; intro: string;
  ctaLabel: string; ctaHref: string; campaignId: string | null; sections: Section[];
};
export type SnapshotFields = {
  publishedSlug: string | null; publishedTitle: string | null; publishedDescription: string | null;
  publishedHeadline: string | null; publishedIntro: string | null; publishedCtaLabel: string | null;
  publishedCtaHref: string | null; publishedCampaignId: string | null; publishedAt: Date | null;
  publishedSections: Section[];
};

const ordered = (sections: Section[]) => [...sections].sort((a, b) => a.position - b.position)
  .map(({ heading, body }) => ({ heading, body }));

// True when the page is published and its draft no longer matches the
// published snapshot (any field, the campaign, or the sections).
export function draftDiffersFromSnapshot(draft: DraftFields, snapshot: SnapshotFields) {
  if (!snapshot.publishedAt) return false;
  const pairs: [unknown, unknown][] = [
    [draft.slug, snapshot.publishedSlug], [draft.title, snapshot.publishedTitle],
    [draft.description, snapshot.publishedDescription], [draft.headline, snapshot.publishedHeadline],
    [draft.intro, snapshot.publishedIntro], [draft.ctaLabel, snapshot.publishedCtaLabel],
    [draft.ctaHref, snapshot.publishedCtaHref], [draft.campaignId, snapshot.publishedCampaignId],
  ];
  if (pairs.some(([a, b]) => a !== b)) return true;
  return JSON.stringify(ordered(draft.sections)) !== JSON.stringify(ordered(snapshot.publishedSections));
}

// The contract's 200 body, built only from the published snapshot.
export function publicLandingBody(page: SnapshotFields & { publishedCampaignCode: string | null }) {
  if (!page.publishedAt || !page.publishedSlug) return null;
  return {
    slug: page.publishedSlug,
    title: page.publishedTitle ?? "",
    description: page.publishedDescription ?? "",
    headline: page.publishedHeadline ?? "",
    intro: page.publishedIntro ?? "",
    sections: ordered(page.publishedSections),
    cta: { label: page.publishedCtaLabel ?? DEFAULT_CTA_LABEL, href: page.publishedCtaHref ?? DEFAULT_CTA_HREF },
    campaignCode: page.publishedCampaignCode ?? null,
    publishedAt: page.publishedAt.toISOString(),
  };
}
