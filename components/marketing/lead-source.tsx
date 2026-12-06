"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { changeAttributionAction } from "@/app/_actions/marketing";
import { field, primary, textLink } from "./styles";

type Campaign = { id: string; name: string };
type Touch = {
  occurredAt: Date;
  channel: string | null;
  utmSource: string | null;
  kind: "website_enquiry" | "booking" | "manual";
  evidence: "verified" | "utm_only" | "self_reported" | "manual" | null;
  link?: { label: string; campaignId: string };
};
const kindLabel = { website_enquiry: "Website enquiry", booking: "Booking", manual: "Manual" };
const evidenceLabel = { verified: "Verified link", utm_only: "UTM only", self_reported: "Self-reported", manual: "Manual evidence" };

function TouchSummary({ touch }: { touch?: Touch }) {
  if (!touch) return "—";
  const description = [
    kindLabel[touch.kind], touch.channel ?? touch.utmSource,
    touch.evidence ? evidenceLabel[touch.evidence] : null,
    touch.occurredAt.toISOString().slice(0, 10),
  ].filter(Boolean).join(" · ");
  return touch.link ? (
    <>
      <Link className={textLink} href={`/marketing/campaigns/${touch.link.campaignId}?tab=links`}>{touch.link.label}</Link>
      <span className="block text-xs text-gray-500">{description}</span>
    </>
  ) : description;
}

export function LeadSource({
  leadId, campaign, first, latest, selfReportedSource, attributionNote, campaigns,
}: {
  leadId: string;
  campaign: Campaign | null;
  first?: Touch;
  latest?: Touch;
  selfReportedSource: string | null;
  attributionNote: string | null;
  campaigns: Campaign[] | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    start(async () => {
      setError("");
      try {
        const result = await changeAttributionAction({
          leadId,
          campaignId: String(form.get("campaignId")) || null,
          reason: String(form.get("reason")),
        });
        if (!result.ok) setError(result.error);
        else {
          setEditing(false);
          router.refresh();
        }
      } catch {
        setError("Could not change the credited campaign. Try again.");
      }
    });
  }

  return (
    <section aria-labelledby="source-heading" className="mx-5 mt-4 rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <h2 id="source-heading" className="text-xs font-semibold uppercase tracking-wide text-gray-500">Source</h2>
        {campaigns && (
          <button type="button" aria-expanded={editing} className={textLink} onClick={() => {
            setError("");
            setEditing(!editing);
          }}>{editing ? "Cancel" : "Change"}</button>
        )}
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 break-words text-sm">
        <dt className="text-gray-500">Credited campaign</dt>
        <dd>{campaign ? <Link className={textLink} href={`/marketing/campaigns/${campaign.id}`}>{campaign.name}</Link> : "Unknown"}</dd>
        <dt className="text-gray-500">First touch</dt><dd className="min-w-0"><TouchSummary touch={first} /></dd>
        <dt className="text-gray-500">Latest touch</dt><dd className="min-w-0"><TouchSummary touch={latest} /></dd>
        <dt className="text-gray-500">Self-reported source</dt><dd className="min-w-0">{selfReportedSource ?? "—"}</dd>
        {attributionNote && <><dt className="text-gray-500">Change reason</dt><dd className="min-w-0">{attributionNote}</dd></>}
      </dl>
      {editing && campaigns && (
        <form onSubmit={submit} className="mt-3 grid gap-3 border-t border-gray-100 pt-3 text-sm">
          <label>Credited campaign
            <select name="campaignId" className={field} defaultValue={campaign?.id ?? ""}>
              <option value="">Unknown</option>
              {campaigns.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label>Reason<textarea name="reason" className={field} maxLength={1000} required /></label>
          {error && <p role="alert" className="text-red-700">{error}</p>}
          <div><button type="submit" className={primary} disabled={pending}>Save change</button></div>
        </form>
      )}
    </section>
  );
}
