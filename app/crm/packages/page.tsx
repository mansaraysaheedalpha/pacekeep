import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { PackagesScreen } from "@/components/crm/packages-screen";

export const metadata: Metadata = { title: "Service packages" };

export default async function PackagesPage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const packages = await prisma.servicePackage.findMany({
    where: { workspaceId: session.workspaceId },
    orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { name: "asc" }],
  });
  return (
    <PackagesScreen
      packages={packages.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        price: p.price,
        unit: p.unit,
        currency: p.currency,
        billing: p.billing,
        priceIsFrom: p.priceIsFrom,
        offerGroup: p.offerGroup,
        offerLimit: p.offerLimit,
        regularPrice: p.regularPrice,
        regularAfterMonths: p.regularAfterMonths,
        archived: p.archivedAt !== null,
      }))}
    />
  );
}
