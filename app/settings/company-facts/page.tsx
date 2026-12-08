import type { Metadata } from "next";

import { getCurrentSession } from "@/lib/auth/session";
import Link from "next/link";
import { CompanyFactsScreen } from "@/components/settings/company-facts-screen";
import { companyKnowledgeSources, listKnowledgeEntries } from "@/lib/company-knowledge/service";
import { BrandSummary } from "@/components/marketing/brand-summary";
import { getBrandKit } from "@/lib/marketing/brand-service";
import { strategyRecords } from "@/lib/marketing/strategy-service";

export const metadata: Metadata = { title: "Company Knowledge" };

export default async function CompanyFactsPage() {
  const session = await getCurrentSession();
  const [facts, { brand, packages }, [plans, audiences], kit] = await Promise.all([
    listKnowledgeEntries(session.workspaceId),
    companyKnowledgeSources(session.workspaceId),
    strategyRecords(session.workspaceId),
    getBrandKit(session.workspaceId),
  ]);
  return (
    <CompanyFactsScreen
      canEdit={session.role === "admin"}
      facts={facts}
      sources={
        <>
          <section id="brand" className="space-y-1 rounded-xl border border-gray-200 bg-white p-3 text-sm wrap-anywhere">
            <h2 className="font-semibold">Brand</h2>
            <BrandSummary kit={kit} />
            <Link className="underline" href="/marketing/brand">Open Marketing Brand</Link>
            {brand?.legalName && <p>{brand.legalName}</p>}
            {brand?.tagline && <p>{brand.tagline}</p>}
            {brand?.website && <p>{brand.website}</p>}
            {session.role === "admin" && <Link className="text-[#2E7D45] hover:underline" href="/settings/branding">Edit branding</Link>}
          </section>
          <section className="space-y-2 rounded-xl border border-gray-200 bg-white p-3 text-sm wrap-anywhere">
            <h2 className="font-semibold">Marketing plans</h2>
            {plans.length === 0 && <p className="text-gray-600">No marketing plans.</p>}
            <ul className="space-y-2">{plans.map((plan) => (
              <li key={plan.id}>
                <Link className="font-medium text-[#2E7D45] hover:underline" href={`/marketing/strategy/${plan.id}`}>{plan.name}</Link>
                <p className="capitalize text-gray-600">{plan.status}</p>
                <p className="whitespace-pre-wrap">{plan.objectives}</p>
              </li>
            ))}</ul>
          </section>
          <section className="space-y-2 rounded-xl border border-gray-200 bg-white p-3 text-sm wrap-anywhere">
            <h2 className="font-semibold">Audiences</h2>
            {audiences.length === 0 && <p className="text-gray-600">No audiences.</p>}
            <ul className="space-y-2">{audiences.map((audience) => (
              <li key={audience.id}>
                <Link className="font-medium text-[#2E7D45] hover:underline" href={`/marketing/strategy#audience-${audience.id}`}>{audience.name}</Link>
                {audience.archivedAt && <span className="ml-2 text-gray-600">Archived</span>}
                <p className="whitespace-pre-wrap">{audience.needs}</p>
              </li>
            ))}</ul>
            <Link className="text-[#2E7D45] hover:underline" href="/marketing/strategy">Open Marketing Strategy</Link>
          </section>
          <section className="space-y-2 rounded-xl border border-gray-200 bg-white p-3 text-sm wrap-anywhere">
            <h2 className="font-semibold">Service packages</h2>
            {packages.length === 0 && <p className="text-gray-600">No active service packages.</p>}
            <ul className="space-y-2">{packages.map((item) => (
              <li key={item.id} id={`package-${item.id}`}>
                <p className="font-medium">{item.name}</p>
                <p className="text-gray-600">{item.priceIsFrom ? "From " : ""}{item.currency} {item.price.toLocaleString()} · {item.billing === "monthly" ? "Monthly" : "One-off"}</p>
                {item.description && <p>{item.description}</p>}
              </li>
            ))}</ul>
            {session.role === "admin" && <Link className="text-[#2E7D45] hover:underline" href="/crm/packages">Manage service packages</Link>}
          </section>
        </>
      }
    />
  );
}
