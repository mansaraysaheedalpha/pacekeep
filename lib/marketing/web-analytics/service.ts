import "server-only";

import type { CurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import {
  GA4_SCOPE, GoogleApiError, SEARCH_CONSOLE_SCOPE, getAccessToken, googleFetch, readServiceAccount, type ServiceAccount,
} from "@/lib/marketing/google/auth";
import {
  exchangeGoogleCode, googleOAuthConfig, openGoogleRefreshToken, refreshGoogleAccessToken, sealGoogleRefreshToken,
  type GoogleOAuthConfig,
} from "@/lib/marketing/google/oauth";
import type { FunnelWindow } from "@/lib/marketing/logic";
import {
  BACKFILL_DAYS, campaignMatcher, DAILY_IMPORT_DAYS, analyticsSettingsInput, ga4ReportUrl, ga4RequestBody, parseGa4Response,
  parseSearchResponse, rangeStart, recentDays, safeErrorMessage, searchQueryUrl, searchRequestBody, searchSummary,
  visitsByCampaign, webSummary,
} from "./logic";

type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };
const failure = (error: string) => ({ ok: false as const, error });
const adminOnly = () => failure("Only the workspace admin can change website analytics.");
const notSetUp = "Google is not connected yet. Click “Connect Google” (see docs/STAGE_4_ANALYTICS.md).";

// account: a service account, used only when given here (tests) or when no
// Google sign-in is stored and GOOGLE_SERVICE_ACCOUNT_JSON is set.
export type ImportDeps = { fetcher?: typeof fetch; account?: ServiceAccount | null; oauth?: GoogleOAuthConfig | null };

const dayDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

export function serviceAccountEmail() {
  return readServiceAccount()?.client_email ?? null;
}

export async function getWebAnalyticsSettings(workspaceId: string) {
  return prisma.marketingWebAnalyticsSettings.findUnique({ where: { workspaceId } });
}

export async function saveWebAnalyticsSettings(ctx: CurrentSession, input: unknown): Promise<Result> {
  if (ctx.role !== "admin") return adminOnly();
  const parsed = analyticsSettingsInput.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? "Check the IDs and try again.");
  const data = {
    ga4PropertyId: parsed.data.ga4PropertyId || null,
    searchConsoleSiteUrl: parsed.data.searchConsoleSiteUrl || null,
  };
  await prisma.marketingWebAnalyticsSettings.upsert({
    where: { workspaceId: ctx.workspaceId },
    create: { workspaceId: ctx.workspaceId, ...data },
    update: data,
  });
  return { ok: true, data: null };
}

type Config = {
  workspaceId: string; ga4PropertyId: string | null; searchConsoleSiteUrl: string | null;
  encryptedGoogleRefreshToken?: string | null;
};

// Stores the refresh token from the Connect Google callback. Admin only.
export async function connectGoogleAccount(ctx: CurrentSession, config: GoogleOAuthConfig, code: string, fetcher?: typeof fetch): Promise<Result> {
  if (ctx.role !== "admin") return adminOnly();
  try {
    const refreshToken = await exchangeGoogleCode(config, code, fetcher);
    const data = { encryptedGoogleRefreshToken: sealGoogleRefreshToken(ctx.workspaceId, refreshToken), googleConnectedAt: new Date() };
    await prisma.marketingWebAnalyticsSettings.upsert({
      where: { workspaceId: ctx.workspaceId }, create: { workspaceId: ctx.workspaceId, ...data }, update: { ...data, lastSyncError: null },
    });
    return { ok: true, data: null };
  } catch (error) {
    return failure(safeErrorMessage(error));
  }
}

// Forgets the stored Google sign-in. The user can also revoke it at myaccount.google.com.
export async function disconnectGoogleAccount(ctx: CurrentSession): Promise<Result> {
  if (ctx.role !== "admin") return adminOnly();
  await prisma.marketingWebAnalyticsSettings.updateMany({
    where: { workspaceId: ctx.workspaceId }, data: { encryptedGoogleRefreshToken: null, googleConnectedAt: null },
  });
  return { ok: true, data: null };
}

// Google sign-in first, then the service account fallback.
async function accessToken(config: Config, deps: ImportDeps) {
  if (deps.account === undefined && config.encryptedGoogleRefreshToken) {
    const oauth = deps.oauth === undefined ? googleOAuthConfig() : deps.oauth;
    if (!oauth) throw new Error("Google sign-in settings are missing in Vercel (GOOGLE_OAUTH_CLIENT_ID and secret).");
    const refreshToken = openGoogleRefreshToken(config.workspaceId, config.encryptedGoogleRefreshToken);
    return refreshGoogleAccessToken(oauth, refreshToken, deps.fetcher);
  }
  const account = deps.account === undefined ? readServiceAccount() : deps.account;
  if (!account) throw new Error(notSetUp);
  return getAccessToken(account, [GA4_SCOPE, SEARCH_CONSOLE_SCOPE], deps.fetcher);
}

async function fetchDay(config: Config, day: string, token: string, fetcher?: typeof fetch) {
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const web = config.ga4PropertyId
    ? parseGa4Response(await googleFetch(ga4ReportUrl(config.ga4PropertyId), {
      method: "POST", headers, body: JSON.stringify(ga4RequestBody(day)),
    }, fetcher).catch((e) => { throw new GoogleApiError(`GA4: ${safeErrorMessage(e)}`); }))
    : null;
  const search = config.searchConsoleSiteUrl
    ? parseSearchResponse(await googleFetch(searchQueryUrl(config.searchConsoleSiteUrl), {
      method: "POST", headers, body: JSON.stringify(searchRequestBody(day)),
    }, fetcher).catch((e) => { throw new GoogleApiError(`Search Console: ${safeErrorMessage(e)}`); }))
    : null;
  return { web, search };
}

// Imports the given days for one workspace. Each day is replaced as a whole
// (delete that day's rows, insert the fresh ones) in one transaction, so
// re-running a day is idempotent. Records last sync time or last error.
export async function importWorkspaceDays(config: Config, days: readonly string[], deps: ImportDeps = {}): Promise<Result<{ days: number }>> {
  const { workspaceId } = config;
  let imported = 0;
  try {
    if (!config.ga4PropertyId && !config.searchConsoleSiteUrl) throw new Error("Add a GA4 property ID or a Search Console property first.");
    const token = await accessToken(config, deps);
    for (const day of days) {
      const { web, search } = await fetchDay(config, day, token, deps.fetcher);
      const date = dayDate(day);
      await prisma.$transaction(async (tx) => {
        if (web) {
          await tx.marketingWebTrafficDay.deleteMany({ where: { workspaceId, date } });
          if (web.length) await tx.marketingWebTrafficDay.createMany({ data: web.map((row) => ({ ...row, workspaceId, date })) });
        }
        if (search) {
          await tx.marketingSearchDay.deleteMany({ where: { workspaceId, date } });
          if (search.length) await tx.marketingSearchDay.createMany({ data: search.map((row) => ({ ...row, workspaceId, date })) });
        }
      });
      imported += 1;
    }
    await prisma.marketingWebAnalyticsSettings.update({ where: { workspaceId }, data: { lastSyncAt: new Date(), lastSyncError: null } });
    return { ok: true, data: { days: imported } };
  } catch (error) {
    const message = safeErrorMessage(error);
    await prisma.marketingWebAnalyticsSettings.update({ where: { workspaceId }, data: { lastSyncError: message } }).catch(() => undefined);
    return failure(message);
  }
}

export async function backfillWebAnalytics(ctx: CurrentSession, deps: ImportDeps = {}) {
  if (ctx.role !== "admin") return adminOnly();
  const config = await getWebAnalyticsSettings(ctx.workspaceId);
  if (!config) return failure("Save the GA4 and Search Console IDs first.");
  return importWorkspaceDays(config, recentDays(BACKFILL_DAYS), deps);
}

// The daily cron: every workspace with at least one ID, last 3 days.
export async function runDailyWebAnalyticsImport(now = new Date(), deps: ImportDeps = {}) {
  const configs = await prisma.marketingWebAnalyticsSettings.findMany({
    where: { OR: [{ ga4PropertyId: { not: null } }, { searchConsoleSiteUrl: { not: null } }] },
    select: { workspaceId: true, ga4PropertyId: true, searchConsoleSiteUrl: true, encryptedGoogleRefreshToken: true },
  });
  const days = recentDays(DAILY_IMPORT_DAYS, now);
  let succeeded = 0;
  let failed = 0;
  for (const config of configs) {
    const result = await importWorkspaceDays(config, days, deps);
    if (result.ok) succeeded += 1; else failed += 1;
  }
  return { workspaces: configs.length, succeeded, failed, days };
}

// Test connection: one tiny request to each configured API. Nothing is stored.
export async function testWebAnalyticsConnection(ctx: CurrentSession, deps: ImportDeps = {}): Promise<Result<string[]>> {
  if (ctx.role !== "admin") return adminOnly();
  const config = await getWebAnalyticsSettings(ctx.workspaceId);
  if (!config?.ga4PropertyId && !config?.searchConsoleSiteUrl) return failure("Save the GA4 and Search Console IDs first.");
  const [day] = recentDays(1);
  const lines: string[] = [];
  try {
    const token = await accessToken(config, deps);
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    for (const [label, url, body] of [
      ["GA4", config.ga4PropertyId && ga4ReportUrl(config.ga4PropertyId), { ...ga4RequestBody(day), limit: "1" }],
      ["Search Console", config.searchConsoleSiteUrl && searchQueryUrl(config.searchConsoleSiteUrl), { ...searchRequestBody(day), rowLimit: 1 }],
    ] as const) {
      if (!url) { lines.push(`${label}: not set.`); continue; }
      try {
        await googleFetch(url, { method: "POST", headers, body: JSON.stringify(body) }, deps.fetcher);
        lines.push(`${label}: connected.`);
      } catch (error) {
        lines.push(`${label}: ${safeErrorMessage(error)}`);
      }
    }
  } catch (error) {
    return failure(safeErrorMessage(error));
  }
  return { ok: true, data: lines };
}

// ---------- Reads ----------

async function campaignLinks(workspaceId: string) {
  return prisma.campaignLink.findMany({
    where: { workspaceId, campaign: { workspaceId } },
    select: { campaignId: true, utmSource: true, utmMedium: true, utmCampaign: true },
  });
}

// Visits (GA4 sessions) per Pacekeep campaign for the funnel. Null = Unattributed.
export async function campaignVisits(workspaceId: string, window: FunnelWindow | null) {
  const [rows, links] = await Promise.all([
    prisma.marketingWebTrafficDay.groupBy({
      by: ["sessionSource", "sessionMedium", "sessionCampaignName"],
      where: { workspaceId, date: window ?? undefined },
      _sum: { sessions: true },
    }),
    campaignLinks(workspaceId),
  ]);
  return visitsByCampaign(rows.map((row) => ({ ...row, sessions: row._sum.sessions ?? 0 })), links);
}

export async function webAnalyticsReport(workspaceId: string, days: number, now = new Date()) {
  const date = { gte: rangeStart(days, now) };
  const [web, search, links] = await Promise.all([
    prisma.marketingWebTrafficDay.findMany({
      where: { workspaceId, date },
      select: { sessionSource: true, sessionMedium: true, sessionCampaignName: true, landingPage: true, sessions: true, totalUsers: true, engagedSessions: true, keyEvents: true },
    }),
    prisma.marketingSearchDay.findMany({
      where: { workspaceId, date },
      select: { query: true, page: true, clicks: true, impressions: true, ctr: true, position: true },
    }),
    campaignLinks(workspaceId),
  ]);
  const totals = { sessions: 0, totalUsers: 0, engagedSessions: 0, keyEvents: 0 };
  for (const row of web) for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] += row[key];
  const visits = visitsByCampaign(web, links);
  const match = campaignMatcher(links);
  return {
    hasWeb: web.length > 0,
    hasSearch: search.length > 0,
    // totalUsers is summed across days and rows, so a person can count more than once.
    totals,
    unattributedVisits: visits.forCampaign(null),
    sources: webSummary(web, (row) => `${row.sessionSource} / ${row.sessionMedium}`),
    unattributedSources: webSummary(web.filter((row) => match(row) === null), (row) => `${row.sessionSource} / ${row.sessionMedium}`, 5),
    landingPages: webSummary(web, (row) => row.landingPage),
    queries: searchSummary(search, (row) => row.query),
    pages: searchSummary(search, (row) => row.page),
  };
}

