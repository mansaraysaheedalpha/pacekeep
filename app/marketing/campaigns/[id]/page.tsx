import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { campaignFormOptions, campaignLinks, campaignReport, getCampaign } from "@/lib/marketing/service";
import { fullUrl } from "@/lib/marketing/logic";
import { CampaignForm, CampaignLinkForm, CopyCampaignLink } from "@/components/marketing/campaign-forms";
import { CampaignMetrics } from "@/components/marketing/results";
import { campaignVisits } from "@/lib/marketing/web-analytics/service";
import { DeleteMarketingButton } from "@/components/marketing/delete-marketing-button";
import { card, textLink } from "@/components/marketing/styles";
import { STAGE_LABEL } from "@/lib/crm/constants";

export const metadata: Metadata = { title: "Campaign" };

export default async function CampaignPage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await getCurrentSession();
  const { id } = await params;
  const { tab } = await searchParams;
  const active = tab === "links" || tab === "results" ? tab : "brief";
  const campaign = await getCampaign(session.workspaceId, id);
  if (!campaign) notFound();

  const day = (date: Date | null) => date?.toISOString().slice(0, 10);
  let content;
  if (active === "brief") {
    const options = await campaignFormOptions(session.workspaceId);
    if (session.role === "admin") {
      content = (
        <>
          <CampaignForm key={id} values={{ ...campaign, audienceIds: campaign.audiences.map(({ audienceId }) => audienceId), startsOn: day(campaign.startsOn), endsOn: day(campaign.endsOn) }} {...options} />
          <DeleteMarketingButton campaignId={id} />
        </>
      );
    } else {
      const details = [
        ["Objective", campaign.objective],
        ["Owner", options.members.find((member) => member.id === campaign.ownerId)?.name],
        ["Business project", options.targets.find((target) => target.id === campaign.targetId)?.title],
        ["Marketing plan", options.plans.find((plan) => plan.id === campaign.marketingPlanId)?.name],
        ["Linked audiences", options.audiences.filter((item) => campaign.audiences.some(({ audienceId }) => audienceId === item.id)).map((item) => item.name).join(", ")],
        ["Start date", day(campaign.startsOn)],
        ["End date", day(campaign.endsOn)],
        ["Budget", campaign.budgetAmount === null ? null : `${campaign.budgetCurrency} ${campaign.budgetAmount.toLocaleString()}`],
        ["Audience", campaign.audience],
        ["Message", campaign.message],
        ["Offer", campaign.offer],
        ["Call to action", campaign.callToAction],
        ["Success measure", campaign.successMeasure],
      ];
      content = (
        <dl className={`${card} space-y-3 text-sm`}>
          {details.filter(([, value]) => value).map(([label, value]) => (
            <div key={label}><dt className="font-semibold">{label}</dt><dd className="whitespace-pre-wrap text-gray-600">{value}</dd></div>
          ))}
        </dl>
      );
    }
  } else if (active === "links") {
    const { links, website } = await campaignLinks(session.workspaceId, id);
    content = (
      <div className="space-y-3">
        {(session.role === "admin" || campaign.ownerId === session.userId) && (
          <CampaignLinkForm campaignId={id} name={campaign.name} website={website} />
        )}
        {links.length === 0 && <p className="text-sm text-gray-500">This campaign has no tracked links yet.</p>}
        {links.map((link) => (
          <article key={link.id} className={card}>
            <h2 className="font-semibold">{link.label}</h2>
            <p className="text-sm capitalize text-gray-500">{link.channel} · {link._count.touchpoints} {link._count.touchpoints === 1 ? "response" : "responses"} (enquiries and bookings)</p>
            <CopyCampaignLink url={fullUrl(link)} />
            {session.role === "admin" && <div className="mt-3"><DeleteMarketingButton campaignId={id} linkId={link.id} /></div>}
          </article>
        ))}
      </div>
    );
  } else {
    const [report, visits] = await Promise.all([campaignReport(session.workspaceId, null, id), campaignVisits(session.workspaceId, null)]);
    content = (
      <div className="space-y-3">
        <section className={card}>
          <h2 className="font-semibold">Results</h2>
          <CampaignMetrics totals={report.totals} showEnquiries visits={visits.forCampaign(id)} />
        </section>
        <section className={card}>
          <h2 className="font-semibold">Credited leads</h2>
          {report.leads.length === 0 ? <p className="mt-2 text-sm text-gray-500">No leads are credited to this campaign yet.</p> : (
            <ul className="mt-2 divide-y divide-gray-100">
              {report.leads.map((lead) => (
                <li key={lead.id} className="flex items-center justify-between gap-3 py-2">
                  <Link href={`/crm/${lead.id}`} className={textLink}>{lead.company}</Link>
                  <span className="text-sm text-gray-500">{STAGE_LABEL[lead.stage]}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  return (
    <main id="main" className="mx-auto min-h-screen max-w-screen-sm space-y-4 bg-gray-50 px-5 py-6">
      <Link className={textLink} href="/marketing">← Marketing</Link>
      <header>
        <h1 className="text-2xl font-semibold">{campaign.name}</h1>
        <p className="text-sm capitalize text-gray-500">{campaign.status}</p>
      </header>
      <nav aria-label="Campaign sections" className="flex gap-5 border-b border-gray-200 text-sm">
        {["brief", "links", "results"].map((section) => (
          <Link key={section} href={`/marketing/campaigns/${id}?tab=${section}`}
            aria-current={active === section ? "page" : undefined}
            className={`py-2 font-semibold capitalize ${active === section ? "border-b-2 border-[#2E7D45] text-[#2E7D45]" : "text-gray-500"}`}>
            {section}
          </Link>
        ))}
      </nav>
      {content}
    </main>
  );
}
