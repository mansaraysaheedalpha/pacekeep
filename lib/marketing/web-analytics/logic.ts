// Pure rules for the GA4 + Search Console import. No Prisma, no server-only.
import { z } from "zod";

// Row caps per workspace per day. The busiest rows are kept (by sessions or
// clicks); the long tail beyond the cap is dropped.
export const WEB_ROWS_PER_DAY = 2_000;
export const SEARCH_ROWS_PER_DAY = 2_000;
export const DAILY_IMPORT_DAYS = 3;
export const BACKFILL_DAYS = 30;
export const RANGE_OPTIONS = [7, 28, 90] as const;
export type RangeDays = (typeof RANGE_OPTIONS)[number];
const MAX_TEXT = 500; // Keeps unique-index keys well under Postgres' btree limit.

export const GA4_DIMENSIONS = ["sessionSource", "sessionMedium", "sessionCampaignName", "landingPage"] as const;
export const GA4_METRICS = ["sessions", "totalUsers", "engagedSessions", "keyEvents"] as const;

// ---------- Settings ----------

const ga4PropertyId = z.string().trim()
  .transform((value) => value.replace(/^properties\//, ""))
  .refine((value) => value === "" || /^\d{1,20}$/.test(value), "The GA4 property ID is the number shown in GA4 Admin → Property details.");

const searchConsoleSiteUrl = z.string().trim().refine((value) => {
  if (value === "") return true;
  if (/^sc-domain:[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && value.endsWith("/") && !url.search && !url.hash;
  } catch {
    return false;
  }
}, "Use sc-domain:example.com or a full https:// address ending in /.");

export const analyticsSettingsInput = z.object({ ga4PropertyId, searchConsoleSiteUrl });
export type AnalyticsSettingsInput = z.infer<typeof analyticsSettingsInput>;

// ---------- Dates ----------

export const isoDay = (date: Date) => date.toISOString().slice(0, 10);

// The last `count` complete UTC days before `now`, oldest first.
export function recentDays(count: number, now = new Date()): string[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: count }, (_, i) => isoDay(new Date(today - (count - i) * 86_400_000)));
}

export function rangeStart(days: number, now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - days * 86_400_000);
}

export function parseRange(value: string | undefined): RangeDays {
  const n = Number(value);
  return (RANGE_OPTIONS as readonly number[]).includes(n) ? n as RangeDays : 28;
}

// ---------- Request bodies ----------

export function ga4RequestBody(day: string) {
  return {
    dateRanges: [{ startDate: day, endDate: day }],
    dimensions: GA4_DIMENSIONS.map((name) => ({ name })),
    metrics: GA4_METRICS.map((name) => ({ name })),
    orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
    limit: String(WEB_ROWS_PER_DAY),
  };
}

export function searchRequestBody(day: string) {
  return { startDate: day, endDate: day, dimensions: ["query", "page"], type: "web", rowLimit: SEARCH_ROWS_PER_DAY, dataState: "final" };
}

export const ga4ReportUrl = (propertyId: string) =>
  `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`;
export const searchQueryUrl = (siteUrl: string) =>
  `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;

// ---------- Response parsing ----------

const count = z.coerce.number().finite().nonnegative();
const ga4Response = z.object({
  dimensionHeaders: z.array(z.object({ name: z.string() })).optional(),
  metricHeaders: z.array(z.object({ name: z.string() })).optional(),
  rows: z.array(z.object({
    dimensionValues: z.array(z.object({ value: z.string().optional() })),
    metricValues: z.array(z.object({ value: z.string().optional() })),
  })).optional(),
});

export type WebRow = {
  sessionSource: string; sessionMedium: string; sessionCampaignName: string; landingPage: string;
  sessions: number; totalUsers: number; engagedSessions: number; keyEvents: number;
};
export type SearchRow = { query: string; page: string; clicks: number; impressions: number; ctr: number; position: number };

const text = (value: string | undefined) => (value ?? "").slice(0, MAX_TEXT) || "(not set)";

export function parseGa4Response(json: unknown): WebRow[] {
  const parsed = ga4Response.safeParse(json);
  if (!parsed.success) throw new Error("GA4 sent a response Pacekeep could not read.");
  const dims = parsed.data.dimensionHeaders?.map(({ name }) => name) ?? [...GA4_DIMENSIONS];
  const mets = parsed.data.metricHeaders?.map(({ name }) => name) ?? [...GA4_METRICS];
  if (GA4_DIMENSIONS.some((d) => !dims.includes(d)) || GA4_METRICS.some((m) => !mets.includes(m))) {
    throw new Error("GA4 sent a report with unexpected columns.");
  }
  const rows = (parsed.data.rows ?? []).map((row) => {
    const dim = (name: string) => text(row.dimensionValues[dims.indexOf(name)]?.value);
    const met = (name: string) => count.parse(row.metricValues[mets.indexOf(name)]?.value ?? "0");
    return {
      sessionSource: dim("sessionSource"), sessionMedium: dim("sessionMedium"),
      sessionCampaignName: dim("sessionCampaignName"), landingPage: dim("landingPage"),
      sessions: Math.round(met("sessions")), totalUsers: Math.round(met("totalUsers")),
      engagedSessions: Math.round(met("engagedSessions")), keyEvents: met("keyEvents"),
    };
  });
  return capWebRows(mergeDuplicates(rows));
}

const searchResponse = z.object({
  rows: z.array(z.object({
    keys: z.array(z.string()).length(2),
    clicks: count, impressions: count, ctr: count, position: count.optional(),
  })).optional(),
});

export function parseSearchResponse(json: unknown): SearchRow[] {
  const parsed = searchResponse.safeParse(json);
  if (!parsed.success) throw new Error("Search Console sent a response Pacekeep could not read.");
  const seen = new Set<string>();
  const rows: SearchRow[] = [];
  for (const row of parsed.data.rows ?? []) {
    const query = text(row.keys[0]);
    const page = text(row.keys[1]);
    const key = `${query}\u0000${page}`;
    if (seen.has(key)) continue; // Only possible after truncation; keep the first (busier) row.
    seen.add(key);
    rows.push({ query, page, clicks: Math.round(row.clicks), impressions: Math.round(row.impressions), ctr: row.ctr, position: row.position ?? 0 });
  }
  return capSearchRows(rows);
}

// Truncation can make two GA4 rows share a key; sum them so the unique index holds.
function mergeDuplicates(rows: WebRow[]) {
  const map = new Map<string, WebRow>();
  for (const row of rows) {
    const key = [row.sessionSource, row.sessionMedium, row.sessionCampaignName, row.landingPage].join("\u0000");
    const existing = map.get(key);
    if (!existing) map.set(key, { ...row });
    else for (const m of GA4_METRICS) existing[m] += row[m];
  }
  return [...map.values()];
}

export function capWebRows(rows: WebRow[], cap = WEB_ROWS_PER_DAY) {
  return [...rows].sort((a, b) => b.sessions - a.sessions).slice(0, cap);
}
export function capSearchRows(rows: SearchRow[], cap = SEARCH_ROWS_PER_DAY) {
  return [...rows].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, cap);
}

// ---------- Campaign matching ----------

export type LinkUtm = { campaignId: string; utmSource: string; utmMedium: string; utmCampaign: string };
const norm = (value: string) => value.trim().toLowerCase();

// GA4 traffic is credited to a Pacekeep campaign when its campaign name,
// source and medium equal a tracked link's UTM values (case-insensitive).
// If only the campaign name matches and every link with that utm_campaign
// belongs to one Pacekeep campaign, that campaign is credited. Otherwise null.
export function campaignMatcher(links: readonly LinkUtm[]) {
  const exact = new Map<string, string>();
  const byName = new Map<string, Set<string>>();
  for (const link of links) {
    exact.set([norm(link.utmCampaign), norm(link.utmSource), norm(link.utmMedium)].join("\u0000"), link.campaignId);
    const name = norm(link.utmCampaign);
    byName.set(name, (byName.get(name) ?? new Set()).add(link.campaignId));
  }
  return (row: { sessionCampaignName: string; sessionSource: string; sessionMedium: string }): string | null => {
    const name = norm(row.sessionCampaignName);
    const hit = exact.get([name, norm(row.sessionSource), norm(row.sessionMedium)].join("\u0000"));
    if (hit) return hit;
    const candidates = byName.get(name);
    return candidates?.size === 1 ? [...candidates][0] : null;
  };
}

export function visitsByCampaign(rows: readonly { sessionCampaignName: string; sessionSource: string; sessionMedium: string; sessions: number }[], links: readonly LinkUtm[]) {
  const match = campaignMatcher(links);
  const visits = new Map<string | null, number>();
  let total = 0;
  for (const row of rows) {
    const id = match(row);
    visits.set(id, (visits.get(id) ?? 0) + row.sessions);
    total += row.sessions;
  }
  return { total, forCampaign: (id: string | null) => visits.get(id) ?? 0 };
}

// ---------- Summaries ----------

type WebMetrics = Pick<WebRow, "sessions" | "totalUsers" | "engagedSessions" | "keyEvents">;

// Groups web rows by a label and sums their metrics, busiest first.
export function webSummary<T extends WebMetrics>(rows: readonly T[], key: (row: T) => string, limit = 10) {
  const map = new Map<string, WebMetrics>();
  for (const row of rows) {
    const k = key(row);
    const acc = map.get(k) ?? { sessions: 0, totalUsers: 0, engagedSessions: 0, keyEvents: 0 };
    for (const m of GA4_METRICS) acc[m] += row[m];
    map.set(k, acc);
  }
  return [...map.entries()].map(([label, v]) => ({ label, ...v })).sort((a, b) => b.sessions - a.sessions).slice(0, limit);
}

// Search totals: CTR is clicks/impressions; position is impression-weighted.
export function searchSummary(rows: readonly SearchRow[], key: (row: SearchRow) => string, limit = 10) {
  const map = new Map<string, { clicks: number; impressions: number; weighted: number }>();
  for (const row of rows) {
    const k = key(row);
    const acc = map.get(k) ?? { clicks: 0, impressions: 0, weighted: 0 };
    acc.clicks += row.clicks;
    acc.impressions += row.impressions;
    acc.weighted += row.position * row.impressions;
    map.set(k, acc);
  }
  return [...map.entries()].map(([label, v]) => ({
    label, clicks: v.clicks, impressions: v.impressions,
    ctr: v.impressions ? v.clicks / v.impressions : 0,
    position: v.impressions ? v.weighted / v.impressions : 0,
  })).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, limit);
}

// Keeps stored error text short and free of anything that looks like a credential.
export function safeErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "Import failed.";
  return message.replace(/(ya29\.|eyJ)[\w.-]+/g, "[redacted]").replace(/-----BEGIN[\s\S]*?-----END[^-]*-----/g, "[redacted]").slice(0, 300);
}
