"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { creativeBriefAction } from "@/app/_actions/creative-briefs";
import { briefSpec, PLATFORM_SPECS } from "@/lib/marketing/platform-specs";
import type { briefChoices } from "@/lib/marketing/brief-service";
import { field, primary } from "./styles";

type Choices = Awaited<ReturnType<typeof briefChoices>>;
type Initial = {
  id: string; title: string; objective: string; keyMessage: string; campaignId: string | null;
  contentId: string | null; audienceId: string | null; platform: string; format: string; logoRequired: boolean;
  callToAction: string; link: string | null; referenceUrls: string[]; referenceIds: string[];
  applyBrand: boolean; deadline: string; ownerId: string; assigneeId: string | null;
};

export function BriefEditor({ choices, initial, owner }: { choices: Choices; initial?: Initial; owner: string }) {
  const router = useRouter();
  const [campaign, setCampaign] = useState(initial?.campaignId ?? "");
  const [content, setContent] = useState(initial?.contentId ?? "");
  const [platform, setPlatform] = useState(initial?.platform ?? "instagram");
  const [format, setFormat] = useState(initial?.format ?? "Portrait image");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const formats = Object.keys(PLATFORM_SPECS[platform as keyof typeof PLATFORM_SPECS]);
  const spec = briefSpec(platform, format);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    setBusy(true);
    setMessage("");
    try {
      const result = await creativeBriefAction({ kind: "save", id: initial?.id ?? null, input: {
        title: value("title"), objective: value("objective"), keyMessage: value("keyMessage"),
        campaignId: campaign, audienceId: value("audienceId"), contentId: content || null, platform, format,
        logoRequired: form.has("logoRequired"), callToAction: value("callToAction"), link: value("link") || null,
        referenceUrls: value("urls").split("\n").map((url) => url.trim()).filter(Boolean),
        referenceIds: form.getAll("reference"), applyBrand: form.has("applyBrand"), deadline: value("deadline"),
        ownerId: value("owner"), assigneeId: value("assignee") || null,
      } });
      if (!result.ok) setMessage(result.error);
      else if (initial) { setMessage("Brief saved."); router.refresh(); }
      else router.push(`/marketing/content/briefs/${result.data.id}`);
    } catch {
      setMessage("Could not save this brief. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return <form onSubmit={save}>
    <fieldset disabled={busy} className="space-y-3">
      <label className="block">Brief name<input name="title" className={field} required maxLength={160} defaultValue={initial?.title} /></label>
      <label className="block">Campaign<select className={field} required value={campaign} onChange={(e) => { setCampaign(e.target.value); setContent(""); }}>
        <option value="">Choose a campaign</option>{choices.campaigns.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label className="block">Audience<select className={field} name="audienceId" required defaultValue={initial?.audienceId ?? ""}>
        <option value="">Choose an audience</option>{choices.audiences.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label className="block">Content item<select className={field} value={content} onChange={(e) => setContent(e.target.value)}>
        <option value="">None</option>{choices.content.filter((item) => !item.campaignId || item.campaignId === campaign).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label className="block">Objective<textarea name="objective" className={field} required defaultValue={initial?.objective} /></label>
      <label className="block">Key message<textarea name="keyMessage" className={field} required defaultValue={initial?.keyMessage} /></label>
      <label className="block">Platform<select className={field} value={platform} onChange={(e) => {
        const key = e.target.value as keyof typeof PLATFORM_SPECS;
        setPlatform(key); setFormat(Object.keys(PLATFORM_SPECS[key])[0]);
      }}>{Object.keys(PLATFORM_SPECS).map((key) => <option key={key}>{key}</option>)}</select></label>
      <label className="block">Format<select className={field} value={format} onChange={(e) => setFormat(e.target.value)}>
        {formats.map((item) => <option key={item}>{item}</option>)}</select></label>
      {spec && <p>{spec.size} · {spec.length} · {spec.ratio}</p>}
      <label className="flex gap-2"><input name="logoRequired" type="checkbox" defaultChecked={initial?.logoRequired} /> Include a logo</label>
      <label className="block">Call to action<input name="callToAction" className={field} defaultValue={initial?.callToAction} /></label>
      <label className="block">Required link<input name="link" type="url" className={field} defaultValue={initial?.link ?? ""} /></label>
      <fieldset className="space-y-1"><legend>Reference assets</legend>{choices.assets.map(({ id, name }) => <label key={id} className="flex gap-2 wrap-anywhere">
        <input type="checkbox" name="reference" value={id} defaultChecked={initial?.referenceIds.includes(id)} />{name}
      </label>)}</fieldset>
      <label className="block">Reference URLs (one HTTPS link per line)<textarea name="urls" className={field} defaultValue={initial?.referenceUrls.join("\n")} /></label>
      <label className="flex gap-2"><input name="applyBrand" type="checkbox" defaultChecked={initial?.applyBrand} /> Apply the current brand kit</label>
      <label className="block">Deadline<input type="date" name="deadline" className={field} required defaultValue={initial?.deadline} /></label>
      <label className="block">Owner<select className={field} name="owner" required defaultValue={initial?.ownerId ?? owner}>
        {choices.members.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label className="block">Assignee<select className={field} name="assignee" defaultValue={initial?.assigneeId ?? ""}>
        <option value="">External</option>{choices.members.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <button className={primary}>{busy ? "Saving…" : initial ? "Save brief" : "Create brief"}</button>
      <p role="status">{message}</p>
    </fieldset>
  </form>;
}
