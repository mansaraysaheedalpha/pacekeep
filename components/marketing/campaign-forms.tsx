"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createCampaignLinkAction, saveCampaignAction } from "@/app/_actions/marketing";
import { CAMPAIGN_CHANNELS, CAMPAIGN_STATUSES, linkDefaults, type CampaignChannel } from "@/lib/marketing/logic";
import { campaignLinkSchema, campaignSchema } from "@/lib/marketing/schemas";
import { card, field, primary } from "./styles";

const briefFields = [
  ["audience", "Audience notes"],
  ["message", "Message"],
  ["offer", "Offer"],
  ["callToAction", "Call to action"],
  ["successMeasure", "Success measure"],
] as const;

export type CampaignFormValues = {
  id?: string;
  name?: string;
  objective?: string;
  status: (typeof CAMPAIGN_STATUSES)[number];
  ownerId: string;
  targetId?: string | null;
  marketingPlanId?: string | null;
  audienceIds?: string[];
  startsOn?: string;
  endsOn?: string;
  budgetAmount?: number | null;
  budgetCurrency?: string | null;
} & Partial<Record<(typeof briefFields)[number][0], string | null>>;

export function CampaignForm({
  values, members, targets, currency, plans, audiences,
}: {
  values: CampaignFormValues;
  members: { id: string; name: string }[];
  targets: { id: string; title: string }[];
  currency: string;
  plans: { id: string; name: string; archived: boolean }[];
  audiences: { id: string; name: string; archived: boolean }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = Object.fromEntries(form);
    const budget = String(fields.budgetAmount).trim();
    const raw = { ...fields, audienceIds: form.getAll("audienceIds"), id: values.id, budgetAmount: budget ? Number(budget) : null };
    const parsed = campaignSchema.safeParse(raw);
    if (!parsed.success) {
      setMessage(parsed.error.issues[0].message);
      setError(true);
      return;
    }
    start(async () => {
      setMessage("");
      try {
        const result = await saveCampaignAction(raw);
        if (!result.ok) {
          setError(true);
          setMessage(result.error);
        } else if (values.id) {
          setError(false);
          setMessage("Campaign saved.");
          router.refresh();
        } else {
          router.push(`/marketing/campaigns/${result.data.id}`);
        }
      } catch {
        setError(true);
        setMessage("Could not save the campaign. Try again.");
      }
    });
  }

  return (
    <form onSubmit={submit} className={`${card} grid gap-4 text-sm font-medium`}>
      <label>Campaign name<input className={field} name="name" required maxLength={160} defaultValue={values.name} /></label>
      <label>Objective<textarea className={field} name="objective" required maxLength={1000} defaultValue={values.objective} /></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label>Status
          <select className={`${field} capitalize`} name="status" defaultValue={values.status}>
            {CAMPAIGN_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
        </label>
        <label>Owner
          <select className={field} name="ownerId" required defaultValue={values.ownerId}>
            <option value="">Choose an owner</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
          </select>
        </label>
        <label>Start date<input className={field} name="startsOn" type="date" defaultValue={values.startsOn} /></label>
        <label>End date<input className={field} name="endsOn" type="date" defaultValue={values.endsOn} /></label>
        <label>Budget amount<input className={field} name="budgetAmount" type="number" min={0} max={2147483647} step={1} defaultValue={values.budgetAmount ?? ""} /></label>
        <label>Budget currency<input className={field} name="budgetCurrency" maxLength={3} placeholder={currency} defaultValue={values.budgetCurrency ?? ""} /></label>
      </div>
      <label>Business project
        <select className={field} name="targetId" defaultValue={values.targetId ?? ""}>
          <option value="">No project</option>
          {targets.map((target) => <option key={target.id} value={target.id}>{target.title}</option>)}
        </select>
      </label>
      <label>Marketing plan
        <select className={field} name="marketingPlanId" defaultValue={values.marketingPlanId ?? ""}>
          <option value="">No plan</option>
          {plans.filter((plan) => !plan.archived || plan.id === values.marketingPlanId).map((plan) => (
            <option key={plan.id} value={plan.id}>{plan.name}{plan.archived ? " (archived)" : ""}</option>
          ))}
        </select>
      </label>
      <fieldset className="min-w-0">
        <legend>Linked audiences</legend>
        {audiences.length === 0 && <p className="text-gray-600">No audiences yet.</p>}
        {audiences.filter((item) => !item.archived || values.audienceIds?.includes(item.id)).map((item) => (
          <label key={item.id} className="mt-2 flex items-center gap-2 wrap-anywhere">
            <input type="checkbox" name="audienceIds" value={item.id} defaultChecked={values.audienceIds?.includes(item.id)} />
            {item.name}{item.archived ? " (archived)" : ""}
          </label>
        ))}
      </fieldset>
      {briefFields.map(([name, label]) => (
        <label key={name}>{label}<textarea className={field} name={name} maxLength={2000} defaultValue={values[name] ?? ""} /></label>
      ))}
      {message && <p role={error ? "alert" : "status"} className={error ? "text-red-700" : "text-gray-600"}>{message}</p>}
      <div><button type="submit" className={primary} disabled={pending}>{values.id ? "Save campaign" : "Create campaign"}</button></div>
    </form>
  );
}

export function CampaignLinkForm({ campaignId, name, website }: { campaignId: string; name: string; website: string }) {
  const router = useRouter();
  const [channel, setChannel] = useState<CampaignChannel>("website");
  const [utms, setUtms] = useState(() => linkDefaults(name, channel));
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = { ...Object.fromEntries(new FormData(form)), campaignId };
    const parsed = campaignLinkSchema.safeParse(raw);
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    start(async () => {
      setError("");
      try {
        const result = await createCampaignLinkAction(raw);
        if (!result.ok) setError(result.error);
        else {
          form.reset();
          setChannel("website");
          setUtms(linkDefaults(name, "website"));
          router.refresh();
        }
      } catch {
        setError("Could not create the tracked link. Try again.");
      }
    });
  }

  return (
    <form onSubmit={submit} className={`${card} grid gap-3 text-sm font-medium`}>
      <h2 className="font-semibold text-gray-900">Create a tracked link</h2>
      <label>Link label<input className={field} name="label" required maxLength={160} /></label>
      <label>Channel
        <select className={`${field} capitalize`} name="channel" value={channel} onChange={(event) => {
          const next = event.target.value as CampaignChannel;
          setChannel(next);
          setUtms((current) => ({ ...current, utmSource: next, utmMedium: CAMPAIGN_CHANNELS[next] }));
        }}>
          {Object.keys(CAMPAIGN_CHANNELS).map((key) => <option key={key}>{key}</option>)}
        </select>
      </label>
      <label>Destination URL<input className={field} type="url" name="destinationUrl" required maxLength={2000} defaultValue={website} /></label>
      <p className="font-normal text-gray-500">Use a public page URL. Existing query parameters and fragments are removed. Keep personal information out of the URL and tracking values.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {([["utmSource", "UTM source"], ["utmMedium", "UTM medium"], ["utmCampaign", "UTM campaign"]] as const).map(([key, label]) => (
          <label key={key}>{label}
            <input className={field} name={key} required maxLength={160} value={utms[key]}
              onChange={(event) => setUtms({ ...utms, [key]: event.target.value })} />
          </label>
        ))}
        <label>UTM content<input className={field} name="utmContent" maxLength={160} /></label>
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div><button type="submit" disabled={pending} className={primary}>Create link</button></div>
    </form>
  );
}

export function CopyCampaignLink({ url }: { url: string }) {
  const [message, setMessage] = useState("");
  return (
    <div className="mt-2 space-y-2">
      <input aria-label="Tracked URL" className={field} value={url} readOnly onFocus={(event) => event.target.select()} />
      <button type="button" className={primary} onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setMessage("Copied.");
        } catch {
          setMessage("Select the URL above to copy it.");
        }
      }}>Copy URL</button>
      {message && <span role="status" className="ml-2 text-xs text-gray-600">{message}</span>}
    </div>
  );
}
