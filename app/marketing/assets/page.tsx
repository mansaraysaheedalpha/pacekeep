import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentSession } from "@/lib/auth/session";
import { AssetDelete, AssetUpload } from "@/components/marketing/asset-controls";
import { card, textLink } from "@/components/marketing/styles";
import { listAssets } from "@/lib/marketing/assets/service";
import { r2Storage } from "@/lib/marketing/assets/r2";

export const metadata: Metadata = { title: "Marketing assets" };

export default async function MarketingAssetsPage() {
  const session = await getCurrentSession();
  const assets = await listAssets(session);
  const configured = r2Storage() !== null;
  const statusLabels = { uploading: "Upload in progress", ready: "Ready", failed: "Upload failed", deleting: "Deletion pending" };
  return (
    <main id="main" className="mx-auto min-h-screen w-full min-w-0 max-w-screen-sm space-y-4 bg-gray-50 px-5 py-6">
      <Link href="/marketing" className={textLink}>← Marketing</Link>
      <h1 className="text-2xl font-semibold">Assets</h1>
      <section className={`${card} space-y-2`}>
        <h2 className="font-semibold">Upload a private asset</h2>
        {configured ? <AssetUpload /> : <p className="text-sm text-gray-600">Asset storage is unavailable in this deployment.</p>}
      </section>
      {assets.length === 0 && <p className="text-sm text-gray-600">No assets yet.</p>}
      <ul className="space-y-2">
        {assets.map((asset) => (
          <li key={asset.id} className={`${card} space-y-2 wrap-anywhere`}>
            <p className="font-semibold">{asset.name}</p>
            <p className="text-sm text-gray-600">{statusLabels[asset.status]} · {Math.max(1, Math.ceil(asset.sizeBytes / 1_000))} KB</p>
            <div className="flex flex-wrap items-center gap-3">
              {configured && asset.status === "ready" && <a href={`/api/marketing/assets/${asset.id}`} className={textLink}>Download</a>}
              {configured && asset.canDelete && <AssetDelete id={asset.id} name={asset.name} />}
              {asset.used && <p className="text-sm text-gray-600">Used in a saved content version.</p>}
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
