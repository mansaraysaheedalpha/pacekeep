import type { getBrandKit } from "@/lib/marketing/brand-service";

export function BrandSummary({ kit }: { kit: Awaited<ReturnType<typeof getBrandKit>> }) {
  if (!kit) return <p>No brand kit has been saved.</p>;
  return <div className="space-y-2 wrap-anywhere">
    {kit.tone && <p><strong>Tone of voice</strong> {kit.tone}</p>}
    {kit.colours.map((item, i) => <p key={i}>{item.name} · {item.hex} · {item.role}</p>)}
    {kit.fonts.map((item, i) => <p key={i}>{item.name} · {item.role} · {item.usage}</p>)}
    {kit.files.map((file, i) => <p key={i}><a className="underline" href={`/api/marketing/assets/${file.assetId}`}>{file.name}</a> · {file.role} · {file.usage}</p>)}
    {Object.entries({ "Words to use": kit.use, "Words to avoid": kit.avoid, Dos: kit.dos, "Don’ts": kit.donts })
      .map(([label, values]) => values.length > 0 && <p key={label}><strong>{label}</strong> {values.join(", ")}</p>)}
    {kit.claims.length > 0 && <div><strong>Approved claims</strong><ul>{kit.claims.map((claim, i) => <li key={i}>{claim.text} · {claim.source}</li>)}</ul></div>}
  </div>;
}
