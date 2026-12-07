"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteMarketingAction } from "@/app/_actions/marketing";

export function DeleteMarketingButton({ campaignId, linkId }: { campaignId: string; linkId?: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const label = linkId ? "Delete link" : "Delete campaign";
  const danger = "min-h-10 rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 disabled:opacity-60";

  function remove() {
    start(async () => {
      try {
        const result = await deleteMarketingAction({ campaignId, linkId, confirmed: true });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        if (linkId) router.refresh();
        else router.replace("/marketing");
      } catch {
        setError("Could not delete this item. Refresh and try again.");
      }
    });
  }

  if (!confirming) {
    return <button type="button" className={danger} onClick={() => setConfirming(true)}>{label}</button>;
  }
  return (
    <div className="space-y-2 rounded-lg border border-red-200 p-3 text-sm" role="group" aria-label={`Confirm ${label.toLowerCase()}`}>
      <p>{linkId
        ? "This tracking URL will no longer credit new enquiries. Existing leads stay credited."
        : "This removes the campaign and its tracked links. Credited leads stay in Sales CRM and show Unknown as their credited campaign."}</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={danger} disabled={pending} onClick={remove}>Confirm {label.toLowerCase()}</button>
        <button type="button" className="min-h-10 rounded-lg border px-3 py-2" disabled={pending} onClick={() => {
          setError("");
          setConfirming(false);
        }}>Cancel</button>
      </div>
    </div>
  );
}
