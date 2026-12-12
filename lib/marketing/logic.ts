import { LEAD_STAGES } from "@/lib/crm/constants";
import { totalsByCurrency } from "@/lib/payments/logic";

export const CAMPAIGN_STATUSES = ["draft", "planned", "active", "paused", "completed", "archived"] as const;
export const CAMPAIGN_CHANNELS = {
  facebook: "social",
  instagram: "social",
  linkedin: "social",
  tiktok: "social",
  youtube: "social",
  whatsapp: "messaging",
  email: "email",
  website: "referral",
  print: "offline",
  event: "offline",
  other: "other",
} as const;
export type CampaignChannel = keyof typeof CAMPAIGN_CHANNELS;

export const QUALIFIED_STAGE = "meeting";
export const QUALIFIED_STAGES = LEAD_STAGES.slice(LEAD_STAGES.indexOf(QUALIFIED_STAGE), LEAD_STAGES.indexOf("lost"));

const utmParams = {
  utmSource: "utm_source",
  utmMedium: "utm_medium",
  utmCampaign: "utm_campaign",
  utmContent: "utm_content",
  utmTerm: "utm_term",
} as const;
type Utms = Partial<Record<keyof typeof utmParams, string | null>>;
type ResolvableLink = Utms & {
  id: string;
  workspaceId: string;
  campaignId: string;
  channel: string;
};

export function fullUrl(link: Utms & { code: string; destinationUrl: string }): string {
  const url = new URL(link.destinationUrl);
  url.search = "";
  url.hash = "";
  for (const [field, param] of Object.entries(utmParams)) {
    const value = link[field as keyof Utms];
    if (value) url.searchParams.set(param, value);
  }
  url.searchParams.set("pk_c", link.code);
  return url.toString();
}

export function resolveTouch(
  input: Utms & { workspaceId: string; pkCode?: string | null },
  linksByCode: ReadonlyMap<string, ResolvableLink>,
) {
  const candidate = input.pkCode ? linksByCode.get(input.pkCode) : undefined;
  const link = candidate?.workspaceId === input.workspaceId ? candidate : undefined;
  const utms = {
    utmSource: link?.utmSource ?? input.utmSource ?? null,
    utmMedium: link?.utmMedium ?? input.utmMedium ?? null,
    utmCampaign: link?.utmCampaign ?? input.utmCampaign ?? null,
    utmContent: link ? link.utmContent ?? null : input.utmContent ?? null,
    utmTerm: input.utmTerm ?? null,
  };
  if (!link && !Object.values(utms).some(Boolean)) return null;
  const source = utms.utmSource?.toLowerCase();
  const medium = utms.utmMedium?.toLowerCase();
  const channel = [source, medium].find((value) => value && Object.hasOwn(CAMPAIGN_CHANNELS, value));
  return {
    ...utms,
    campaignId: link?.campaignId ?? null,
    campaignLinkId: link?.id ?? null,
    channel: link?.channel ?? channel ?? null,
    evidence: link ? "verified" as const : "utm_only" as const,
  };
}

export function linkDefaults(name: string, channel: CampaignChannel) {
  const slug = name.toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  return { utmSource: channel, utmMedium: CAMPAIGN_CHANNELS[channel], utmCampaign: slug.slice(0, 160) };
}

export const FUNNEL_PERIODS = { month: "This month", quarter: "This quarter", all: "All time" } as const;
export type FunnelPeriod = keyof typeof FUNNEL_PERIODS;

export type FunnelWindow = { gte: Date; lt: Date };

export function funnelWindow(period: FunnelPeriod, now = new Date()): FunnelWindow | null {
  if (period === "all") return null;
  const month = now.getUTCMonth();
  const start = period === "month" ? month : month - month % 3;
  const span = period === "month" ? 1 : 3;
  return {
    gte: new Date(Date.UTC(now.getUTCFullYear(), start, 1)),
    lt: new Date(Date.UTC(now.getUTCFullYear(), start + span, 1)),
  };
}

type FunnelLead = {
  attributedCampaignId: string | null;
  createdAt: Date;
  attributionLockedAt: Date | null;
  stage: string;
  closedAt: Date | null;
};
type FunnelPayment = { amount: number; currency: string; receivedOn: Date };

export function summarizeFunnel(
  leads: readonly FunnelLead[],
  enquiries: number,
  payments: readonly FunnelPayment[],
  window: FunnelWindow | null,
  bookings = 0,
) {
  const inPeriod = (date: Date | null) => date !== null && (!window || (date >= window.gte && date < window.lt));
  return {
    enquiries,
    bookings,
    leads: leads.filter((lead) => inPeriod(lead.createdAt)).length,
    qualified: leads.filter((lead) => inPeriod(lead.attributionLockedAt)).length,
    won: leads.filter((lead) => lead.stage === "won" && inPeriod(lead.closedAt)).length,
    cash: totalsByCurrency(payments.filter((payment) => inPeriod(payment.receivedOn))),
  };
}
