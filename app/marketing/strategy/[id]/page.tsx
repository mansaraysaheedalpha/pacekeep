import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CampaignMetrics } from "@/components/marketing/results";
import { PlanForm } from "@/components/marketing/strategy-forms";
import { card, textLink } from "@/components/marketing/styles";
import { getCurrentSession } from "@/lib/auth/session";
import { campaignFormOptions } from "@/lib/marketing/service";
import { marketingPlanView } from "@/lib/marketing/strategy-service";

export const metadata: Metadata = { title: "Marketing plan" };

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getCurrentSession();
  const [view, options] = await Promise.all([
    marketingPlanView(session.workspaceId, id),
    session.role === "admin" ? campaignFormOptions(session.workspaceId) : null,
  ]);
  if (!view) notFound();
  const { plan, results, ownerName } = view;
  const day = (value: Date) => value.toISOString().slice(0, 10);
  return (
    <main id="main" className="mx-auto min-h-screen w-full min-w-0 max-w-screen-sm space-y-4 bg-gray-50 px-5 py-6">
      <Link href="/marketing/strategy" className={textLink}>← Strategy</Link>
      <header className="wrap-anywhere">
        <h1 className="text-2xl font-semibold">{plan.name}</h1>
        <p className="text-sm text-gray-600"><span className="capitalize">{plan.status}</span> · {day(plan.periodStart)} to {day(plan.periodEnd)}</p>
      </header>
      <dl className={`${card} grid gap-3 text-sm wrap-anywhere sm:grid-cols-2`}>
        {[
          ["Owner", ownerName], ["Objectives", plan.objectives], ["Positioning", plan.positioning],
          ["Channels", plan.channels.join(", ")],
          ["Budget", plan.budgetAmount === null ? null : `${plan.budgetCurrency} ${plan.budgetAmount.toLocaleString()}`],
        ].filter(([, value]) => value).map(([label, value]) => (
          <div key={label}><dt className="font-semibold">{label}</dt><dd className="whitespace-pre-wrap text-gray-700">{value}</dd></div>
        ))}
      </dl>
      {options && (
        <details className={card}><summary className="cursor-pointer font-semibold">Edit plan</summary>
          <PlanForm plan={plan} projectIds={plan.projects.map(({ target }) => target.id)} options={options} userId={session.userId} />
        </details>
      )}
      <section className={`${card} space-y-2 wrap-anywhere`}>
        <h2 className="font-semibold">Linked projects</h2>
        {plan.projects.length === 0 && <p className="text-sm text-gray-600">No linked projects.</p>}
        <ul className="space-y-1">{plan.projects.map(({ target }) => (
          <li key={target.id}><Link className={textLink} href={`/targets/${target.id}`}>{target.title}</Link></li>
        ))}</ul>
      </section>
      <section className={card}>
        <h2 className="font-semibold">Campaign results · all time</h2>
        <CampaignMetrics totals={results.totals} showEnquiries />
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Linked campaigns</h2>
        {plan.campaigns.length === 0 && <p className="text-sm text-gray-600">No linked campaigns. Choose this plan on a campaign’s Brief tab.</p>}
        {plan.campaigns.map((campaign) => (
          <article key={campaign.id} className={`${card} wrap-anywhere`}>
            <Link className={textLink} href={`/marketing/campaigns/${campaign.id}?tab=results`}>{campaign.name}</Link>
            <CampaignMetrics totals={results.forCampaign(campaign.id)} showEnquiries />
          </article>
        ))}
      </section>
    </main>
  );
}
