"use client";

import { JobProgress } from "@/components/ai/job-progress";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ExternalLink, Lightbulb, Loader2, Plus, Search, Trash2 } from "lucide-react";

import { showToast } from "@/components/ui/toast";
import { saveOpportunityAction } from "@/app/_actions/opportunities";
import {
  OPP_KIND_LABEL,
  OPP_STATUS_LABEL,
  OPP_STATUSES,
  type OppKind,
  type OppStatus,
  type Report,
} from "@/lib/opportunities/logic";

type Query = { market: string; focus?: string };
export type ResearchRow = {
  id: string;
  status: "running" | "done" | "failed";
  query: Query;
  results: Report | null;
  error: string | null;
  createdAt: string;
};
type Saved = { id: string; title: string; kind: string; status: string; owner: string | null; market: string | null };

function host(u: string) {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
}
const kindLabel = (k: string) => OPP_KIND_LABEL[k as OppKind] ?? k;

export function OpportunitiesScreen({ initial, saved, enabled }: { initial: ResearchRow[]; saved: Saved[]; enabled: boolean }) {
  const router = useRouter();
  const [runs, setRuns] = useState<ResearchRow[]>(initial);
  const [activeId, setActiveId] = useState<string | null>(initial[0]?.id ?? null);
  const [form, setForm] = useState({ market: "", focus: "" });
  const [starting, setStarting] = useState(false);
  const [savingIdx, setSavingIdx] = useState<number | null>(null);
  const [savedTitles, setSavedTitles] = useState<Set<string>>(new Set(saved.map((s) => s.title.toLowerCase())));
  const [filter, setFilter] = useState<OppStatus | "all">("all");
  const stepping = useRef<string | null>(null);
  const [jobIds, setJobIds] = useState<Record<string, string>>({});
  // Stop polling when the screen closes; the job carries on in the background.
  useEffect(() => () => {
    stepping.current = null;
  }, []);

  const active = runs.find((r) => r.id === activeId) ?? null;
  const patch = (id: string, p: Partial<ResearchRow>) => setRuns((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));

  const step = useCallback(async (id: string) => {
    if (stepping.current === id) return;
    stepping.current = id;
    try {
      // The work runs in a background job; poll its status.
      for (let i = 0; i < 2000 && stepping.current === id; i++) {
        if (i > 0) await new Promise((r) => setTimeout(r, 4000));
        let res: Response;
        try {
          res = await fetch(`/api/opportunities/research/${id}/step`, { method: "POST" });
        } catch {
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }
        if (!res.ok) {
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }
        const d = (await res.json()) as Pick<ResearchRow, "status" | "results" | "error"> & { jobId?: string | null };
        if (d.jobId) setJobIds((m) => ({ ...m, [id]: d.jobId! }));
        patch(id, d);
        if (d.status !== "running") return;
      }
    } finally {
      stepping.current = null;
    }
  }, []);

  useEffect(() => {
    if (active?.status === "running") void step(active.id);
  }, [active?.id, active?.status, step]);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setStarting(true);
    try {
      const q = { market: form.market.trim(), focus: form.focus.trim() };
      const res = await fetch("/api/opportunities/research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(q) });
      const d = (await res.json()) as { id?: string; jobId?: string; error?: string };
      if (!res.ok || !d.id) return showToast({ kind: "error", message: d.error ?? "Couldn't start the research." });
      if (d.jobId) setJobIds((m) => ({ ...m, [d.id!]: d.jobId! }));
      setRuns((rs) => [{ id: d.id!, status: "running", query: q, results: null, error: null, createdAt: new Date().toISOString() }, ...rs]);
      setActiveId(d.id);
    } catch {
      showToast({ kind: "error", message: "You seem to be offline. Try again." });
    } finally {
      setStarting(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this research run? Saved opportunities stay.")) return;
    await fetch(`/api/opportunities/research/${id}`, { method: "DELETE" }).catch(() => null);
    setRuns((rs) => rs.filter((r) => r.id !== id));
    if (activeId === id) setActiveId(null);
  }

  async function saveItem(idx: number) {
    const item = active?.results?.opportunities[idx];
    if (!item || !active) return;
    setSavingIdx(idx);
    try {
      const r = await saveOpportunityAction(null, {
        title: item.title,
        kind: item.kind,
        market: active.query.market,
        problem: item.problem,
        whoHasIt: item.whoHasIt,
        howToServe: item.howToServe,
        pricingModel: item.pricingModel,
        evidence: item.evidence,
      });
      if (!r.ok) return showToast({ kind: "error", message: r.error });
      setSavedTitles((s) => new Set(s).add(item.title.toLowerCase()));
      showToast({ kind: "success", message: "Saved to the tracker as an idea." });
      router.refresh();
    } finally {
      setSavingIdx(null);
    }
  }

  const shown = filter === "all" ? saved : saved.filter((s) => s.status === filter);

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-28">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href="/crm" aria-label="Back to Sales" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 text-xl font-semibold text-gray-900">Opportunities</h1>
        <Link href="/crm/opportunities/new" className="flex items-center gap-1 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700">
          <Plus className="h-4 w-4" /> Add
        </Link>
      </header>
      <p className="mx-5 mt-1 text-sm text-gray-600">What else could we sell? Research a market, then track the best ideas.</p>

      <section className="mx-5 mt-4">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Research a market</h2>
        {enabled ? (
          <form onSubmit={start} className="space-y-2 rounded-xl border border-gray-200 bg-white p-3">
            <label className="block text-sm">
              <span className="text-gray-700">Market</span>
              <input
                value={form.market}
                onChange={(e) => setForm({ ...form, market: e.target.value })}
                placeholder="e.g. Hospitality businesses in Freetown"
                required
                minLength={3}
                maxLength={150}
                className="mt-1 h-11 w-full rounded-md border border-gray-300 px-3 text-base"
              />
            </label>
            <label className="block text-sm">
              <span className="text-gray-700">Focus (optional)</span>
              <input
                value={form.focus}
                onChange={(e) => setForm({ ...form, focus: e.target.value })}
                placeholder="e.g. recurring revenue, online bookings"
                maxLength={300}
                className="mt-1 h-11 w-full rounded-md border border-gray-300 px-3 text-base"
              />
            </label>
            <button
              type="submit"
              disabled={starting || active?.status === "running"}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[#2E7D45] text-sm font-medium text-white disabled:opacity-50"
            >
              {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Research
            </button>
            <p className="text-xs text-gray-500">Uses Company facts, service packages and CRM totals. No client details are sent.</p>
          </form>
        ) : (
          <p className="rounded-xl border border-dashed border-gray-300 bg-white p-3 text-sm text-gray-600">The assistant isn&apos;t set up yet.</p>
        )}

        {runs.length > 1 ? (
          <div className="mt-2 flex gap-2 overflow-x-auto text-sm">
            {runs.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setActiveId(r.id)}
                className={`shrink-0 rounded-full border px-3 py-1 ${r.id === activeId ? "border-[#2E7D45] bg-[#2E7D45]/5 text-[#2E7D45]" : "border-gray-200 bg-white text-gray-700"}`}
              >
                {r.query.market}
              </button>
            ))}
          </div>
        ) : null}

        {active ? (
          <div className="mt-3 space-y-3">
            <div className="flex items-center gap-2 text-sm text-gray-700">
              <span className="flex-1 truncate font-medium">{active.query.market}</span>
              <button type="button" onClick={() => remove(active.id)} aria-label="Delete research" className="grid h-8 w-8 place-items-center rounded-full hover:bg-gray-100">
                <Trash2 className="h-4 w-4 text-gray-500" />
              </button>
            </div>
            {active.status === "running" ? (
              <JobProgress
                jobId={jobIds[active.id] ?? null}
                onCancelled={() => patch(active.id, { status: "failed", error: "Cancelled." })}
              />
            ) : null}
            {active.status === "failed" ? (
              <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{active.error ?? "The research failed."}</p>
            ) : null}
            {active.results ? (
              <>
                <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  These are hypotheses to investigate, not confirmed demand. Check the sources and talk to customers before building anything.
                </p>
                {active.results.note ? <p className="text-sm text-gray-600">{active.results.note}</p> : null}
                {active.results.opportunities.map((o, i) => {
                  const isSaved = savedTitles.has(o.title.toLowerCase());
                  return (
                    <article key={i} className="rounded-xl border border-gray-200 bg-white p-3 text-sm">
                      <p className="text-xs font-medium text-[#2E7D45]">{kindLabel(o.kind)} · hypothesis</p>
                      <h3 className="mt-0.5 font-semibold text-gray-900">{o.title}</h3>
                      <dl className="mt-2 space-y-1.5 text-gray-700">
                        <div><dt className="inline font-medium">Problem: </dt><dd className="inline">{o.problem}</dd></div>
                        {o.whoHasIt ? <div><dt className="inline font-medium">Who has it: </dt><dd className="inline">{o.whoHasIt}</dd></div> : null}
                        {o.howToServe ? <div><dt className="inline font-medium">How we could serve it: </dt><dd className="inline">{o.howToServe}</dd></div> : null}
                        {o.pricingModel ? <div><dt className="inline font-medium">Possible pricing: </dt><dd className="inline">{o.pricingModel}</dd></div> : null}
                      </dl>
                      <ul className="mt-2 space-y-0.5">
                        {o.evidence.map((u) => (
                          <li key={u}>
                            <a href={u} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-xs text-[#2E7D45] underline">
                              <ExternalLink className="h-3 w-3" /> {host(u)}
                            </a>
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        disabled={isSaved || savingIdx !== null}
                        onClick={() => saveItem(i)}
                        className="mt-3 h-9 w-full rounded-md border border-[#2E7D45]/30 text-sm font-medium text-[#2E7D45] disabled:opacity-50"
                      >
                        {isSaved ? "Saved" : savingIdx === i ? "Saving…" : "Save to tracker"}
                      </button>
                    </article>
                  );
                })}
              </>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="mx-5 mt-6">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Tracker</h2>
        <div className="mb-2 flex gap-2 overflow-x-auto text-sm">
          {(["all", ...OPP_STATUSES] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setFilter(s)}
              className={`shrink-0 rounded-full border px-3 py-1 ${filter === s ? "border-[#2E7D45] bg-[#2E7D45]/5 text-[#2E7D45]" : "border-gray-200 bg-white text-gray-700"}`}
            >
              {s === "all" ? "All" : OPP_STATUS_LABEL[s]}
            </button>
          ))}
        </div>
        {shown.length === 0 ? (
          <p className="rounded-xl border border-dashed border-gray-300 bg-white p-3 text-sm text-gray-600">
            Nothing here yet. Save ideas from a research run or add your own.
          </p>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {shown.map((o) => (
              <li key={o.id}>
                <Link href={`/crm/opportunities/${o.id}`} className="flex items-start gap-3 px-3 py-2.5 hover:bg-gray-50">
                  <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-gray-900">{o.title}</span>
                    <span className="block truncate text-xs text-gray-500">
                      {kindLabel(o.kind)}{o.owner ? ` · ${o.owner}` : ""}{o.market ? ` · ${o.market}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{OPP_STATUS_LABEL[o.status as OppStatus] ?? o.status}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
