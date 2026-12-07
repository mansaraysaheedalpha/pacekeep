import type { Metadata } from "next";
import Link from "next/link";
import { AudienceForm, PlanForm, StrategyRecordActions } from "@/components/marketing/strategy-forms";
import { card, textLink } from "@/components/marketing/styles";
import { getCurrentSession } from "@/lib/auth/session";
import { campaignFormOptions } from "@/lib/marketing/service";
import { strategyRecords } from "@/lib/marketing/strategy-service";

export const metadata: Metadata = { title: "Marketing strategy" };

export default async function MarketingStrategyPage() {
  const session = await getCurrentSession();
  const admin = session.role === "admin";
  const [[plans, audiences], options] = await Promise.all([
    strategyRecords(session.workspaceId),
    admin ? campaignFormOptions(session.workspaceId) : null,
  ]);
  return (
    <main className="mx-auto min-h-screen w-full min-w-0 max-w-screen-sm space-y-5 bg-gray-50 px-5 py-6" id="main">
      <Link href="/marketing" className={textLink}>← Marketing</Link>
      <h1 className="text-2xl font-semibold">Marketing strategy</h1>
      <section className="space-y-3" aria-labelledby="plans">
        <h2 id="plans" className="text-xl font-semibold">Marketing plans</h2>
        {options && <details className={card}><summary className="cursor-pointer font-semibold">New marketing plan</summary><PlanForm options={options} userId={session.userId} /></details>}
        {plans.length === 0 && <p className="text-sm text-gray-600">No marketing plans yet.</p>}
        {plans.map((plan) => (
          <article className={`${card} space-y-2 wrap-anywhere`} key={plan.id}>
            <Link className={textLink} href={`/marketing/strategy/${plan.id}`}>{plan.name}</Link>
            <p className="text-sm capitalize text-gray-600">{plan.status} · {plan.periodStart.toISOString().slice(0, 10)} to {plan.periodEnd.toISOString().slice(0, 10)}</p>
            {admin && <StrategyRecordActions id={plan.id} type="plan" archived={plan.status === "archived"} />}
          </article>
        ))}
      </section>
      <section className="space-y-3" aria-labelledby="audiences">
        <h2 id="audiences" className="text-xl font-semibold">Audiences</h2>
        {admin && <details className={card}><summary className="cursor-pointer font-semibold">New audience</summary><AudienceForm /></details>}
        {audiences.length === 0 && <p className="text-sm text-gray-600">No audiences yet.</p>}
        {audiences.map((audience) => (
          <article id={`audience-${audience.id}`} className={`${card} space-y-2 wrap-anywhere`} key={audience.id}>
            <h3 className="font-semibold">{audience.name}{audience.archivedAt && <span className="ml-2 text-sm font-normal text-gray-600">Archived</span>}</h3>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              {[
                ["Industries", audience.industries.join(", ")], ["Business size", audience.businessSize],
                ["Locations", audience.locations.join(", ")], ["Decision maker", audience.decisionMaker],
                ["Needs", audience.needs], ["Notes", audience.notes],
              ].filter(([, value]) => value).map(([label, value]) => (
                <div key={label}><dt className="font-medium">{label}</dt><dd className="whitespace-pre-wrap text-gray-700">{value}</dd></div>
              ))}
            </dl>
            {admin && <>
              <details><summary className="cursor-pointer font-medium">Edit audience</summary><AudienceForm audience={audience} /></details>
              <StrategyRecordActions id={audience.id} type="audience" archived={audience.archivedAt !== null} />
            </>}
          </article>
        ))}
      </section>
    </main>
  );
}
