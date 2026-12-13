import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentSession } from "@/lib/auth/session";
import { FUNNEL_PERIODS, funnelWindow, type FunnelPeriod } from "@/lib/marketing/logic";
import { campaignReport, listCampaigns } from "@/lib/marketing/service";
import { campaignVisits } from "@/lib/marketing/web-analytics/service";
import { CampaignMetrics, cashText } from "@/components/marketing/results";
import { card, field, primary, textLink } from "@/components/marketing/styles";

export const metadata: Metadata = { title: "Marketing" };

export default async function MarketingPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; campaign?: string; archived?: string }>;
}) {
  const { workspaceId, role } = await getCurrentSession();
  const { period: requestedPeriod, campaign: requestedCampaign, archived } = await searchParams;
  const period = requestedPeriod && Object.hasOwn(FUNNEL_PERIODS, requestedPeriod)
    ? requestedPeriod as FunnelPeriod
    : "month";
  const campaigns = await listCampaigns(workspaceId);
  const includeArchived = archived === "yes";
  const filterCampaigns = campaigns.filter(({ status }) => includeArchived || status !== "archived");
  const selected = filterCampaigns.find(({ id }) => id === requestedCampaign);
  const overviewResults = campaignReport(workspaceId, null);
  const [report, overview, visits, allVisits] = await Promise.all([
    period === "all" && !selected ? overviewResults : campaignReport(workspaceId, funnelWindow(period), selected?.id),
    overviewResults,
    campaignVisits(workspaceId, funnelWindow(period)),
    campaignVisits(workspaceId, null),
  ]);
  const active = campaigns.filter(({ status }) => status === "active");
  const other = campaigns.filter(({ status }) => status !== "active");
  const funnel = [
    [selected?.name ?? "All campaigns and Unknown", report.totals, selected ? visits.forCampaign(selected.id) : visits.total] as const,
    ...(!selected ? [["Unknown", report.forCampaign(null), visits.forCampaign(null)] as const] : []),
  ];

  return (
    <main id="main" className="mx-auto min-h-screen w-full min-w-0 max-w-screen-sm space-y-5 bg-gray-50 px-5 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Marketing</h1>
        {role === "admin" && <Link href="/marketing/campaigns/new" className={primary}>Create campaign</Link>}
      </header>
      <nav aria-label="Marketing tools" className="flex flex-wrap gap-4">
        <Link href="/marketing/analytics" className={textLink}>Analytics</Link>
        <Link href="/marketing/strategy" className={textLink}>Strategy</Link>
        <Link href="/marketing/content" className={textLink}>Content</Link>
        <Link href="/marketing/social" className={textLink}>Social accounts</Link>
        <Link href="/marketing/brand" className={textLink}>Brand</Link>
        <Link href="/marketing/assets" className={textLink}>Assets</Link>
        <Link href="/marketing/landing-pages" className={textLink}>Landing pages</Link>
        <Link href="/marketing/content?tab=queue" className={textLink}>Publishing queue</Link>
        <Link href="/marketing/content?tab=calendar" className={textLink}>Calendar</Link>
      </nav>

      <section aria-labelledby="funnel-heading" className={card}>
        <h2 id="funnel-heading" className="text-lg font-semibold">Campaign funnel</h2>
        <form action="/marketing" className="mt-3 flex flex-wrap items-end gap-3 text-sm">
          <label className="min-w-32 flex-1">Period
            <select name="period" className={field} defaultValue={period}>
              {Object.entries(FUNNEL_PERIODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="min-w-32 flex-1">Campaign
            <select name="campaign" className={field} defaultValue={selected?.id ?? ""}>
              <option value="">All campaigns</option>
              {filterCampaigns.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className="flex w-full items-center gap-2">
            <input type="checkbox" name="archived" value="yes" defaultChecked={includeArchived} />
            Include archived campaigns
          </label>
          <button type="submit" className={primary}>Apply</button>
        </form>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-gray-500">
              <tr>{["Source", "Visits", "Enquiries", "Bookings", "Qualified", "Won", "Cash collected"].map((label) => (
                <th key={label} scope="col" className="px-2 py-2 font-medium">{label}</th>
              ))}</tr>
            </thead>
            <tbody>
              {funnel.map(([label, row, rowVisits]) => (
                <tr key={label} className="border-t border-gray-100 align-top">
                  <th scope="row" className="px-2 py-2 font-medium">{label}</th>
                  <td className="px-2 py-2">{rowVisits.toLocaleString()}</td>
                  <td className="px-2 py-2">{row.enquiries}</td>
                  <td className="px-2 py-2">{row.bookings}</td>
                  <td className="px-2 py-2">{row.qualified}</td>
                  <td className="px-2 py-2">{row.won}</td>
                  <td className="px-2 py-2">{cashText(row.cash)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-gray-500">Visits are website sessions from GA4, matched to campaigns by their tracked-link UTM values; unmatched visits show under Unknown (see Analytics for Unattributed by source). Enquiries count where they came from. Qualification, wins and payments follow the campaign credited on the lead.</p>
      </section>

      <section aria-labelledby="active-heading" className="space-y-3">
        <h2 id="active-heading" className="text-lg font-semibold">Active campaigns</h2>
        {active.length === 0 && <p className="text-sm text-gray-500">There are no active campaigns yet.</p>}
        {active.map(({ id, name }) => (
          <article key={id} className={card}>
            <Link href={`/marketing/campaigns/${id}`} className={`${textLink} wrap-anywhere`}>{name}</Link>
            <CampaignMetrics totals={overview.forCampaign(id)} visits={allVisits.forCampaign(id)} />
          </article>
        ))}
      </section>

      {other.length > 0 && (
        <section aria-labelledby="other-heading" className={card}>
          <h2 id="other-heading" className="text-lg font-semibold">Other campaigns</h2>
          <ul className="mt-2 divide-y divide-gray-100">
            {other.map(({ id, name, status }) => (
              <li key={id} className="flex items-center justify-between gap-3 py-2">
                <Link href={`/marketing/campaigns/${id}`} className={`${textLink} min-w-0 wrap-anywhere`}>{name}</Link>
                <span className="text-xs capitalize text-gray-500">{status}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
