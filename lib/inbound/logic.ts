import { z } from "zod";

// Pure rules for the inbound lead feed (website enquiries). No database or
// server-only imports here so they can be unit-tested directly.

export const INBOUND_SOURCE_WEBSITE = "website";
export const LEAD_SOURCE_WEBSITE = "Website";
export const RATE_LIMIT_PER_MINUTE = 60;
export const KEY_PREFIX_LENGTH = 6;

const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => (typeof v === "string" ? v.trim().slice(0, max) : ""))
    .transform((v) => (v ? v : null));

export const websiteLeadSchema = z.object({
  externalId: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).pipe(z.string().min(1).max(200)),
  name: text(200).min(1),
  email: z.string().trim().toLowerCase().email().max(320),
  organisation: optText(200),
  service: optText(200),
  topic: optText(200),
  message: text(10000).min(1),
  createdAt: z
    .string()
    .optional()
    .nullable()
    .transform((v) => {
      if (!v) return null;
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? null : d;
    }),
  sourceUrl: optText(2000),
  pkCode: optText(64),
  utmSource: optText(160),
  utmMedium: optText(160),
  utmCampaign: optText(160),
  utmContent: optText(160),
  utmTerm: optText(160),
  landingUrl: optText(2000),
  selfReportedSource: optText(500),
});

export type WebsiteLeadInput = z.output<typeof websiteLeadSchema>;

export type ParsedWebsiteLead = Partial<Pick<WebsiteLeadInput,
  "pkCode" | "utmSource" | "utmMedium" | "utmCampaign" | "utmContent" | "utmTerm" | "landingUrl" | "selfReportedSource"
>> & {
  externalId: string;
  name: string;
  email: string;
  company: string;
  topic: string | null;
  message: string;
  createdAt: Date | null;
  sourceUrl: string | null;
};

// Validate + normalise an incoming body. Returns a short error message on
// failure (never echoes the input back).
export function parseWebsiteLead(
  body: unknown,
): { ok: true; data: ParsedWebsiteLead } | { ok: false; error: string } {
  const r = websiteLeadSchema.safeParse(body);
  if (!r.success) {
    const issue = r.error.issues[0];
    const field = issue?.path?.join(".") || "body";
    return { ok: false, error: `Invalid field: ${field}` };
  }
  const d = r.data;
  return {
    ok: true,
    data: {
      externalId: d.externalId,
      name: collapse(d.name),
      email: d.email,
      company: collapse(d.organisation ?? d.name),
      topic: d.service ?? d.topic ?? null,
      message: d.message,
      createdAt: d.createdAt,
      sourceUrl: d.sourceUrl,
      ...(d.pkCode ? { pkCode: d.pkCode } : {}),
      ...(d.utmSource ? { utmSource: d.utmSource } : {}),
      ...(d.utmMedium ? { utmMedium: d.utmMedium } : {}),
      ...(d.utmCampaign ? { utmCampaign: d.utmCampaign } : {}),
      ...(d.utmContent ? { utmContent: d.utmContent } : {}),
      ...(d.utmTerm ? { utmTerm: d.utmTerm } : {}),
      ...(d.landingUrl ? { landingUrl: d.landingUrl } : {}),
      ...(d.selfReportedSource ? { selfReportedSource: d.selfReportedSource } : {}),
    },
  };
}

function collapse(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

// Parse "Authorization: Bearer <key>". Returns null for anything else.
export function bearerToken(header: string | null | undefined): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header.trim());
  return m ? m[1] : null;
}

export function normCompany(s: string | null | undefined): string {
  return (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

export function normEmail(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase();
}

export type OpenLeadLite = {
  id: string;
  company: string;
  email: string | null;
};

// Find an open lead that this enquiry duplicates: same email first, then
// same company name (case-insensitive). Returns null when it's new.
export function findDuplicate(
  enquiry: { email: string; company: string },
  openLeads: OpenLeadLite[],
): OpenLeadLite | null {
  const email = normEmail(enquiry.email);
  if (email) {
    const byEmail = openLeads.find((l) => normEmail(l.email) === email);
    if (byEmail) return byEmail;
  }
  const company = normCompany(enquiry.company);
  if (company) {
    const byCompany = openLeads.find((l) => normCompany(l.company) === company);
    if (byCompany) return byCompany;
  }
  return null;
}

export function notificationText(company: string, topic: string | null): string {
  return `New website enquiry: ${company}${topic ? ` — ${topic}` : ""}`;
}

// Body of the timeline activity holding the full enquiry.
export function activityBody(e: ParsedWebsiteLead): string {
  const lines = [`Website enquiry from ${e.name} <${e.email}>`];
  if (e.company !== e.name) lines.push(`Organisation: ${e.company}`);
  if (e.topic) lines.push(`Topic: ${e.topic}`);
  if (e.sourceUrl) lines.push(`Page: ${e.sourceUrl}`);
  lines.push("", e.message);
  return lines.join("\n");
}

// Fixed-window counter: allowed while fewer than `limit` hits in the
// current minute. Mutates and returns the state.
export type RateWindow = { windowStart: number; count: number };
export function rateLimitHit(
  state: RateWindow | undefined,
  now: number,
  limit = RATE_LIMIT_PER_MINUTE,
  windowMs = 60_000,
): { allowed: boolean; state: RateWindow } {
  const s = !state || now - state.windowStart >= windowMs ? { windowStart: now, count: 0 } : state;
  if (s.count >= limit) return { allowed: false, state: s };
  s.count += 1;
  return { allowed: true, state: s };
}

export function keyPrefix(rawKey: string): string {
  return rawKey.slice(0, KEY_PREFIX_LENGTH);
}
