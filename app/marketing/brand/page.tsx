import Link from "next/link";
import { getCurrentSession } from "@/lib/auth/session";
import { listAssets } from "@/lib/marketing/assets/service";
import { getBrandKit } from "@/lib/marketing/brand-service";
import { EMPTY_BRAND } from "@/lib/marketing/brand-logic";
import { BrandEditor } from "@/components/marketing/brand-editor";
import { BrandSummary } from "@/components/marketing/brand-summary";
import { card, textLink } from "@/components/marketing/styles";

export default async function BrandPage() {
  const session = await getCurrentSession();
  const [kit, assets] = await Promise.all([getBrandKit(session.workspaceId), session.role === "admin" ? listAssets(session) : []]);
  return <main id="main" className="mx-auto w-full min-w-0 max-w-screen-md space-y-4 p-5">
    <Link href="/marketing" className={textLink}>Marketing</Link>
    <h1 className="text-2xl font-semibold">Brand kit</h1>
    <section className={card}>
      {session.role === "admin" ? <BrandEditor initial={kit ?? EMPTY_BRAND} assets={assets.filter((asset) => asset.status === "ready")} /> : <BrandSummary kit={kit} />}
    </section>
  </main>;
}
