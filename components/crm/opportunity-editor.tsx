"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ExternalLink, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { showToast } from "@/components/ui/toast";
import { deleteOpportunityAction, saveOpportunityAction } from "@/app/_actions/opportunities";
import {
  answeredCount,
  canMoveOpportunity,
  OPP_KIND_LABEL,
  OPP_KINDS,
  OPP_STATUS_LABEL,
  OPP_STATUSES,
  VALIDATION_QUESTIONS,
  type Answers,
  type OppKind,
  type OppStatus,
} from "@/lib/opportunities/logic";

type Form = {
  title: string;
  kind: string;
  status: string;
  ownerId: string | null;
  market: string;
  problem: string;
  whoHasIt: string;
  howToServe: string;
  pricingModel: string;
  evidence: string[];
  answers: Answers;
  packageId: string | null;
};

const field = "mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-base";

export function OpportunityEditor({
  id,
  initial,
  members,
  packages,
  isAdmin,
}: {
  id: string | null;
  initial: Form;
  members: { id: string; name: string }[];
  packages: { id: string; name: string }[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [f, setF] = useState<Form>(initial);
  const [evidenceText, setEvidenceText] = useState(initial.evidence.join("\n"));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    setBusy(true);
    try {
      const r = await saveOpportunityAction(id, {
        title: f.title,
        kind: f.kind as OppKind,
        ...(id ? { status: f.status as OppStatus } : {}),
        ownerId: f.ownerId,
        market: f.market,
        problem: f.problem,
        whoHasIt: f.whoHasIt,
        howToServe: f.howToServe,
        pricingModel: f.pricingModel,
        evidence: evidenceText.split(/\s+/).filter(Boolean),
        answers: f.answers as Record<string, string>,
        packageId: f.packageId,
      });
      if (!r.ok) return showToast({ kind: "error", message: r.error });
      showToast({ kind: "success", message: "Saved." });
      if (!id) router.replace(`/crm/opportunities/${r.data.id}`);
      else router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!id || !window.confirm("Delete this opportunity? This can't be undone.")) return;
    setBusy(true);
    const r = await deleteOpportunityAction(id);
    setBusy(false);
    if (!r.ok) return showToast({ kind: "error", message: r.error });
    router.replace("/crm/opportunities");
  }

  const statusOptions = OPP_STATUSES.filter((s) => canMoveOpportunity(initial.status, s));

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-28">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href="/crm/opportunities" aria-label="Back to Opportunities" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 truncate text-xl font-semibold text-gray-900">{id ? "Opportunity" : "New opportunity"}</h1>
        {id && isAdmin ? (
          <button type="button" onClick={remove} disabled={busy} aria-label="Delete" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
            <Trash2 className="h-4 w-4 text-gray-500" />
          </button>
        ) : null}
      </header>
      <p className="mx-5 mt-1 text-xs text-gray-500">A hypothesis to investigate, not confirmed demand.</p>

      <div className="mx-5 mt-4 space-y-3 rounded-xl border border-gray-200 bg-white p-3 text-sm">
        <label className="block">
          <span className="text-gray-700">Title</span>
          <input value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={160} className={field} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-gray-700">Type</span>
            <select value={f.kind} onChange={(e) => set("kind", e.target.value)} className={field}>
              {OPP_KINDS.map((k) => <option key={k} value={k}>{OPP_KIND_LABEL[k]}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-gray-700">Status</span>
            <select value={f.status} onChange={(e) => set("status", e.target.value)} disabled={!id} className={field}>
              {statusOptions.map((s) => <option key={s} value={s}>{OPP_STATUS_LABEL[s]}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-gray-700">Owner</span>
            <select value={f.ownerId ?? ""} onChange={(e) => set("ownerId", e.target.value || null)} className={field}>
              <option value="">No owner</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-gray-700">Service package</span>
            <select value={f.packageId ?? ""} onChange={(e) => set("packageId", e.target.value || null)} className={field}>
              <option value="">None yet</option>
              {packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        </div>
        <label className="block">
          <span className="text-gray-700">Market</span>
          <input value={f.market} onChange={(e) => set("market", e.target.value)} maxLength={200} className={field} />
        </label>
        {([
          ["problem", "Problem observed"],
          ["whoHasIt", "Who has it"],
          ["howToServe", "How we could serve it"],
          ["pricingModel", "Possible pricing model"],
        ] as const).map(([k, label]) => (
          <label key={k} className="block">
            <span className="text-gray-700">{label}</span>
            <textarea value={f[k]} onChange={(e) => set(k, e.target.value)} rows={2} className={field} />
          </label>
        ))}
        <label className="block">
          <span className="text-gray-700">Evidence (one link per line)</span>
          <textarea value={evidenceText} onChange={(e) => setEvidenceText(e.target.value)} rows={3} className={`${field} text-sm`} />
        </label>
        {initial.evidence.length ? (
          <ul className="space-y-0.5">
            {initial.evidence.map((u) => (
              <li key={u}>
                <a href={u} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 break-all text-xs text-[#2E7D45] underline">
                  <ExternalLink className="h-3 w-3 shrink-0" /> {u}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <section className="mx-5 mt-5">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
          Validation · {answeredCount(f.answers)}/{VALIDATION_QUESTIONS.length} answered
        </h2>
        <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-3 text-sm">
          {VALIDATION_QUESTIONS.map((q) => (
            <label key={q.key} className="block">
              <span className="text-gray-700">{q.label}</span>
              <textarea
                value={f.answers[q.key] ?? ""}
                onChange={(e) => set("answers", { ...f.answers, [q.key]: e.target.value })}
                rows={2}
                className={field}
              />
            </label>
          ))}
        </div>
      </section>

      <div className="mx-5 mt-5">
        <Button type="button" onClick={save} disabled={busy || f.title.trim().length < 2} className="w-full">
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </main>
  );
}
