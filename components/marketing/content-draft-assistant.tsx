"use client";

import Link from "next/link";
import { useState } from "react";
import { draftMarketingCopyAction } from "@/app/_actions/marketing-draft";
import { marketingContentAction } from "@/app/_actions/marketing-content";
import { BRAND_CITATION } from "@/lib/marketing/brand-logic";
import { card, field, primary, textLink } from "./styles";

type Draft = Extract<Awaited<ReturnType<typeof draftMarketingCopyAction>>, { ok: true }>["data"];

export function ContentDraftAssistant() {
  const [request, setRequest] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  async function generate() {
    setPending(true);
    setDraft(null);
    setMessage("");
    try {
      const response = await draftMarketingCopyAction(request);
      if (response.ok) { setDraft(response.data); setTitle(response.data.title); }
      else setMessage(response.error);
    } catch {
      setMessage("Could not draft content. Try again.");
    } finally {
      setPending(false);
    }
  }
  async function save() {
    if (!draft?.body) return;
    setPending(true);
    setMessage("");
    try {
      const form = new FormData();
      form.set("kind", "save");
      form.set("contentId", "");
      form.set("campaignId", "");
      form.set("title", title);
      form.set("body", draft.body);
      const result = await marketingContentAction(form);
      if (result.ok) { setDraft(null); setRequest(""); setMessage("Content draft created."); }
      else setMessage(result.error);
    } catch {
      setMessage("Could not create the draft. Try again.");
    } finally {
      setPending(false);
    }
  }
  return <details className={card}>
    <summary className="cursor-pointer font-semibold">Draft with AI</summary>
    <div className="space-y-2">
      <label className="block">Content request<textarea className={field} maxLength={3000} value={request} onChange={(e) => setRequest(e.target.value)} /></label>
      <button className={primary} disabled={pending || request.trim().length < 10} onClick={generate}>{pending ? "Working…" : "Generate draft"}</button>
      {draft && <section className="space-y-2 wrap-anywhere">
        <h2 className="font-semibold">{draft.title}</h2>
        <p className="whitespace-pre-wrap">{draft.body || "No copy passed the claim check."}</p>
        {draft.usedBrand && <Link className={textLink} href={BRAND_CITATION}>Source · Brand kit</Link>}
        {draft.claims.length > 0 && <ul>{draft.claims.map(({ text, source, needsVerification }, i) => (
          <li key={i}>{text} · {needsVerification ? <strong>Needs verification</strong> : source}</li>
        ))}</ul>}
        <label className="block">Content item name<input className={field} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} /></label>
        <button className={primary} disabled={pending || !draft.body || !title.trim()} onClick={save}>Create content draft</button>
      </section>}
      <p role="status">{message}</p>
    </div>
  </details>;
}
