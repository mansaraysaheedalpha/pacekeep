"use client";

import { useState, useTransition } from "react";
import { marketingMetaInsightsAction } from "@/app/_actions/marketing-meta-insights";

export function MetaPostInsights({ publicationId }: { publicationId: string }) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof marketingMetaInsightsAction>> | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="min-w-0 space-y-2 border-t pt-3 text-sm">
      <button
        type="button"
        disabled={pending}
        className="rounded-md border px-3 py-2 font-medium disabled:opacity-60"
        onClick={() => start(async () => {
          setResult(null);
          try {
            setResult(await marketingMetaInsightsAction(publicationId));
          } catch {
            setResult({ ok: false, error: "Could not load insights right now. Try again shortly." });
          }
        })}
      >
        {pending ? "Loading insights…" : result?.ok ? "Refresh post insights" : "View post insights"}
      </button>
      {result && !result.ok && <p role="alert" className="text-red-700">{result.error}</p>}
      {result?.ok && (
        <div role="status" className="space-y-2">
          <dl className="grid grid-cols-2 gap-2">
            {result.data.metrics.map(({ label, count }) => (
              <div key={label} className="min-w-0 rounded-md bg-gray-50 p-2">
                <dt>{label}</dt>
                <dd className="font-semibold">{count === null ? "Unavailable" : count.toLocaleString()}</dd>
              </div>
            ))}
          </dl>
          <p className="text-gray-600">Checked {new Date(result.data.checkedAt).toLocaleString()}</p>
        </div>
      )}
    </div>
  );
}
