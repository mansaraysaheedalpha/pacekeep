import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentSession } from "@/lib/auth/session";
import { RANGE_OPTIONS, parseRange } from "@/lib/marketing/web-analytics/logic";
import { getWebAnalyticsSettings, serviceAccountEmail, webAnalyticsReport } from "@/lib/marketing/web-analytics/service";
import { googleOAuthConfig } from "@/lib/marketing/google/oauth";
import { WebAnalyticsSettings } from "@/components/marketing/web-analytics-settings";
import { card, textLink } from "@/components/marketing/styles";

export const metadata: Metadata = { title: "Marketing analytics" };
export const maxDuration = 300; // The 30-day backfill runs as a server action from this page.

const num = (n: number) => Math.round(n).toLocaleString();
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

function Table({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <section className={card}>
      <h2 className="text-lg font-semibold">{caption}</h2>
      {rows.length === 0 ? <p className="mt-2 text-sm text-gray-500">No data for this period.</p> : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-gray-500">
              <tr>{head.map((h, i) => <th key={h} scope="col" className={`px-2 py-2 font-medium ${i ? "text-right" : ""}`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map(([label, ...values], index) => (
                <tr key={`${label}-${index}`} className="border-t border-gray-100 align-top">
                  <th scope="row" className="max-w-48 px-2 py-2 font-medium break-all">{label}</th>
                  {values.map((value, i) => <td key={i} className="px-2 py-2 text-right whitespace-nowrap">{value}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default async function MarketingAnalyticsPage({ searchParams }: { searchParams: Promise<{ days?: string; google?: string }> }) {
  const { workspaceId, role } = await getCurrentSession();
  const params = await searchParams;
  const days = parseRange(params.days);
  const googleResult = params.google === "connected" || params.google === "failed" ? params.google : null;
  const [settings, report] = await Promise.all([getWebAnalyticsSettings(workspaceId), webAnalyticsReport(workspaceId, days)]);
  const configured = !!(settings?.ga4PropertyId || settings?.searchConsoleSiteUrl);

  return (
    <main id="main" className="mx-auto min-h-screen w-full min-w-0 max-w-screen-sm space-y-5 bg-gray-50 px-5 py-6">
      <header className="space-y-1">
        <Link href="/marketing" className={textLink}>← Marketing</Link>
        <h1 className="text-2xl font-semibold text-gray-900">Website analytics</h1>
        <p className="text-sm text-gray-600">Visits from Google Analytics 4 and searches from Google Search Console, imported daily.</p>
      </header>

      <nav aria-label="Date range" className="flex flex-wrap gap-2">
        {RANGE_OPTIONS.map((option) => (
          <Link key={option} href={`/marketing/analytics?days=${option}`} aria-current={option === days ? "page" : undefined}
            className={`min-h-10 rounded-lg border px-3 py-2 text-sm font-semibold ${option === days ? "border-[#2E7D45] bg-[#2E7D45] text-white" : "border-gray-300 bg-white text-gray-900"}`}>
            Last {option} days
          </Link>
        ))}
      </nav>

      {!configured ? (
        <section className={card}><p className="text-sm text-gray-600">Website analytics are not set up yet. {role === "admin" ? "Connect Google and add the IDs below." : "Ask the workspace admin to add them."}</p></section>
      ) : !report.hasWeb && !report.hasSearch ? (
        <section className={card}><p className="text-sm text-gray-600">No data yet. The first import runs at 04:00 UTC, or the admin can use “Backfill last 30 days” below.</p></section>
      ) : (
        <>
          <section aria-labelledby="totals-heading" className={card}>
            <h2 id="totals-heading" className="text-lg font-semibold">Totals</h2>
            <dl className="mt-3 grid grid-cols-2 gap-3">
              {([["Sessions", report.totals.sessions], ["Users", report.totals.totalUsers], ["Engaged sessions", report.totals.engagedSessions], ["Key events", report.totals.keyEvents]] as const).map(([label, value]) => (
                <div key={label}><dt className="text-xs text-gray-500">{label}</dt><dd className="text-xl font-semibold text-gray-900">{num(value)}</dd></div>
              ))}
            </dl>
            <p className="mt-3 text-xs text-gray-500">Users are added up day by day, so one person on two days counts twice. Unattributed sessions (not matched to a campaign link): {num(report.unattributedVisits)}.</p>
          </section>
          <Table caption="Top sources" head={["Source / medium", "Sessions", "Engaged", "Key events"]}
            rows={report.sources.map((r) => [r.label, num(r.sessions), num(r.engagedSessions), num(r.keyEvents)])} />
          <Table caption="Unattributed by source" head={["Source / medium", "Sessions"]}
            rows={report.unattributedSources.map((r) => [r.label, num(r.sessions)])} />
          <Table caption="Top landing pages" head={["Page", "Sessions", "Engaged", "Key events"]}
            rows={report.landingPages.map((r) => [r.label, num(r.sessions), num(r.engagedSessions), num(r.keyEvents)])} />
          <Table caption="Top search queries" head={["Query", "Clicks", "Impr.", "CTR", "Pos."]}
            rows={report.queries.map((r) => [r.label, num(r.clicks), num(r.impressions), pct(r.ctr), r.position.toFixed(1)])} />
          <Table caption="Top search pages" head={["Page", "Clicks", "Impr.", "CTR", "Pos."]}
            rows={report.pages.map((r) => [r.label, num(r.clicks), num(r.impressions), pct(r.ctr), r.position.toFixed(1)])} />
          <p className="text-xs text-gray-500">Search Console data arrives 2–3 days late. Pacekeep keeps the busiest 2,000 rows per day for each source.</p>
        </>
      )}

      <WebAnalyticsSettings
        isAdmin={role === "admin"}
        google={{ connectedAt: settings?.googleConnectedAt?.toISOString() ?? null, available: !!googleOAuthConfig(), result: googleResult }}
        clientEmail={serviceAccountEmail()}
        settings={settings && {
          ga4PropertyId: settings.ga4PropertyId, searchConsoleSiteUrl: settings.searchConsoleSiteUrl,
          lastSyncAt: settings.lastSyncAt?.toISOString() ?? null, lastSyncError: settings.lastSyncError,
        }}
      />
    </main>
  );
}
