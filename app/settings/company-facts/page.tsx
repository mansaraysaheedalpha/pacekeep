import type { Metadata } from "next";

import { getCurrentSession } from "@/lib/auth/session";
import Link from "next/link";
import { CompanyFactsScreen } from "@/components/settings/company-facts-screen";
import { companyKnowledgeSources, listKnowledgeEntries } from "@/lib/company-knowledge/service";

export const metadata: Metadata = { title: "Company Knowledge" };

export default async function CompanyFactsPage() {
  const session = await getCurrentSession();
  const [facts, { brand, packages }] = await Promise.all([
    listKnowledgeEntries(session.workspaceId),
    companyKnowledgeSources(session.workspaceId),
  ]);
  return (
    <CompanyFactsScreen
      canEdit={session.role === "admin"}
      facts={facts}
      sources={
        <>
          <section id="brand" className="space-y-1 rounded-xl border border-gray-200 bg-white p-3 text-sm wrap-anywhere">
            <h2 className="font-semibold">Brand</h2>
            {brand?.legalName && <p>{brand.legalName}</p>}
            {brand?.tagline && <p>{brand.tagline}</p>}
            {brand?.website && <p>{brand.website}</p>}
            {session.role === "admin" && <Link className="text-[#2E7D45] hover:underline" href="/settings/branding">Edit branding</Link>}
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
