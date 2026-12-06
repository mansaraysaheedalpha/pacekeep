"use client";

import { JobProgress } from "@/components/ai/job-progress";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ExternalLink, Search, Trash2 } from "lucide-react";

import { showToast } from "@/components/ui/toast";

type Prospect = {
  name: string;
  area: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  industry: string | null;
  why: string;
  sources: string[];
  inCrm?: boolean;
  leadId?: string;
};
type Query = { type: string; area: string; count: number; service?: string };
export type SearchRow = {
  id: string;
  status: "running" | "done" | "failed";
  query: Query;
  results: { prospects: Prospect[]; note: string | null } | null;
  error: string | null;
  createdAt: string;
};

const COUNTS = [5, 10, 20];

function host(u: string) {
  try {
    return new URL(u.startsWith("http") ? u : `https://${u}`).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
}
function href(u: string) {
  return u.startsWith("http") ? u : `https://${u}`;
}

export function ProspectorScreen({ services, initial, enabled }: { services: string[]; initial: SearchRow[]; enabled: boolean }) {
  const router = useRouter();
  const [searches, setSearches] = useState<SearchRow[]>(initial);
  const [activeId, setActiveId] = useState<string | null>(initial[0]?.id ?? null);
  const [form, setForm] = useState({ type: "", area: "Freetown", count: 10, service: "" });
  const [starting, setStarting] = useState(false);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(false);
  const [research, setResearch] = useState<{ done: number; total: number } | null>(null);
  const stepping = useRef<string | null>(null);
  const [jobIds, setJobIds] = useState<Record<string, string>>({});
  // Stop polling when the screen closes; the job carries on in the background.
  useEffect(() => () => {
    stepping.current = null;
  }, []);

  const active = searches.find((s) => s.id === activeId) ?? null;
  const patch = (id: string, p: Partial<SearchRow>) => setSearches((ss) => ss.map((s) => (s.id === id ? { ...s, ...p } : s)));

  // Keep a running search moving while this screen is open.
  const step = useCallback(async (id: string) => {
    if (stepping.current === id) return;
    stepping.current = id;
    try {
      // The work runs in a background job; poll its status.
      for (let i = 0; i < 2000 && stepping.current === id; i++) {
        if (i > 0) await new Promise((r) => setTimeout(r, 4000));
        let res: Response;
        try {
          res = await fetch(`/api/prospector/${id}/step`, { method: "POST" });
        } catch {
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }
        if (!res.ok) {
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }
        const d = (await res.json()) as Pick<SearchRow, "status" | "results" | "error"> & { jobId?: string | null };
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
      const q = { type: form.type.trim(), area: form.area.trim(), count: form.count, service: form.service };
      const res = await fetch("/api/prospector", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(q) });
      const d = (await res.json()) as { id?: string; jobId?: string; error?: string };
      if (!res.ok || !d.id) return showToast({ kind: "error", message: d.error ?? "Couldn't start the search." });
      if (d.jobId) setJobIds((m) => ({ ...m, [d.id!]: d.jobId! }));
      const row: SearchRow = { id: d.id, status: "running", query: q, results: null, error: null, createdAt: new Date().toISOString() };
      setSearches((ss) => [row, ...ss]);
      setActiveId(d.id);
      setTicked(new Set());
    } catch {
      showToast({ kind: "error", message: "You seem to be offline. Try again." });
    } finally {
      setStarting(false);
    }
  }

  async function addSelected() {
    if (!active || ticked.size === 0) return;
    setAdding(true);
    try {
      const res = await fetch(`/api/prospector/${active.id}/add`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ indices: [...ticked] }),
      });
      const d = (await res.json()) as { results?: SearchRow["results"]; added?: number; error?: string };
      if (!res.ok || !d.results) return showToast({ kind: "error", message: d.error ?? "Couldn't add them." });
      patch(active.id, { results: d.results });
      setTicked(new Set());
      showToast({ kind: "success", message: `Added ${d.added} as prospects.` });
      router.refresh();
    } catch {
      showToast({ kind: "error", message: "You seem to be offline. Try again." });
    } finally {
      setAdding(false);
    }
  }

  async function researchAll() {
    const ids = (active?.results?.prospects ?? []).map((p) => p.leadId).filter((x): x is string => Boolean(x));
    if (ids.length === 0) return;
    if (!window.confirm(`Research ${ids.length} lead${ids.length === 1 ? "" : "s"} and save a brief to each timeline? This takes about 30 seconds each.`)) return;
    setResearch({ done: 0, total: ids.length });
    let failed = 0;
    for (let i = 0; i < ids.length; i++) {
      try {
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: [{ role: "user", content: "Research this lead and save a brief. Don't ask questions; if you find little, save a short brief saying so." }],
            context: { leadId: ids[i] },
          }),
        });
        if (!res.ok) failed++;
      } catch {
        failed++;
      }
      setResearch({ done: i + 1, total: ids.length });
    }
    setResearch(null);
    showToast({ kind: failed ? "error" : "success", message: failed ? `Done, but ${failed} failed. Try those from the lead page.` : "Briefs saved to each lead's timeline." });
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this search? Leads you added stay in the CRM.")) return;
    await fetch(`/api/prospector/${id}`, { method: "DELETE" }).catch(() => {});
    setSearches((ss) => ss.filter((s) => s.id !== id));
    if (activeId === id) setActiveId(null);
  }

  const prospects = active?.results?.prospects ?? [];
  const addedCount = prospects.filter((p) => p.leadId).length;

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-28">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href="/crm" aria-label="Back to Sales" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-xl font-semibold text-gray-900">Find prospects</h1>
      </header>
      <p className="mt-1 px-5 text-sm text-gray-600">
        The assistant searches the web for businesses that fit, checks them against your CRM and lists them. Nothing is added until you
        tick and press Add.
      </p>

      {!enabled ? (
        <p className="mx-5 mt-4 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">The assistant isn&apos;t set up yet.</p>
      ) : (
        <form onSubmit={start} className="mx-5 mt-4 space-y-3 rounded-xl border border-gray-200 bg-white p-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              <span className="text-gray-700">Type of business</span>
              <input
                id="pf-type"
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                maxLength={100}
                placeholder="e.g. hotels, bars, clinics"
                className="mt-1 h-11 w-full rounded-md border border-gray-300 px-3 text-base"
              />
            </label>
            <label className="text-sm">
              <span className="text-gray-700">Area</span>
              <input
                id="pf-area"
                value={form.area}
                onChange={(e) => setForm({ ...form, area: e.target.value })}
                maxLength={100}
                placeholder="e.g. Lumley, Freetown"
                className="mt-1 h-11 w-full rounded-md border border-gray-300 px-3 text-base"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              <span className="text-gray-700">How many</span>
              <select
                id="pf-count"
                value={form.count}
                onChange={(e) => setForm({ ...form, count: Number(e.target.value) })}
                className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-base"
              >
                {COUNTS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="text-gray-700">Service to pitch</span>
              <select
                id="pf-service"
                value={form.service}
                onChange={(e) => setForm({ ...form, service: e.target.value })}
                className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-base"
              >
                <option value="">Any that fits</option>
                {services.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            type="submit"
            disabled={starting || form.type.trim().length < 2 || form.area.trim().length < 2}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[#2E7D45] text-sm font-medium text-white disabled:opacity-40"
          >
            <Search className="h-4 w-4" /> {starting ? "Starting…" : "Find businesses"}
          </button>
          <p className="text-xs text-gray-400">Takes 1–3 minutes. Keep this screen open; if you leave, it carries on when you come back.</p>
        </form>
      )}

      {searches.length > 1 ? (
        <div className="mt-4 flex gap-2 overflow-x-auto px-5 text-sm">
          {searches.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setActiveId(s.id);
                setTicked(new Set());
              }}
              className={`shrink-0 rounded-full border px-3 py-1 ${s.id === activeId ? "border-[#2E7D45] bg-[#2E7D45]/5 text-[#2E7D45]" : "border-gray-200 bg-white text-gray-700"}`}
            >
              {s.query.type} · {s.query.area}
            </button>
          ))}
        </div>
      ) : null}

      {active ? (
        <section className="mx-5 mt-4">
          <div className="mb-2 flex items-center gap-2">
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">
              {active.query.count} {active.query.type} in {active.query.area}
              {active.query.service ? ` · ${active.query.service}` : ""}
            </h2>
            <button type="button" onClick={() => void remove(active.id)} aria-label="Delete this search" className="text-gray-400 hover:text-red-600">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>

          {active.status === "running" ? (
            <JobProgress
              jobId={jobIds[active.id] ?? null}
              label={"Searching the web and checking each business… this can take a few minutes. You can leave this page; we'll notify you when it's ready."}
              onCancelled={() => patch(active.id, { status: "failed", error: "Cancelled." })}
            />
          ) : active.status === "failed" ? (
            <p className="rounded-xl border border-red-200 bg-white px-3 py-3 text-sm text-red-700">{active.error ?? "The search failed."}</p>
          ) : (
            <>
              {active.results?.note ? <p className="mb-2 text-sm text-gray-600">{active.results.note}</p> : null}
              {prospects.length === 0 ? (
                <p className="rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm text-gray-600">No businesses found. Try a wider area.</p>
              ) : (
                <ul className="space-y-2">
                  {prospects.map((p, i) => {
                    const locked = Boolean(p.leadId || p.inCrm);
                    return (
                      <li key={i} className={`rounded-xl border bg-white px-3 py-2.5 ${ticked.has(i) ? "border-[#2E7D45]" : "border-gray-200"}`}>
                        <label className="flex gap-3">
                          <input
                            type="checkbox"
                            disabled={locked}
                            checked={ticked.has(i)}
                            onChange={(e) =>
                              setTicked((t) => {
                                const n = new Set(t);
                                if (e.target.checked) n.add(i);
                                else n.delete(i);
                                return n;
                              })
                            }
                            className="mt-1 h-5 w-5 shrink-0 accent-[#2E7D45]"
                            aria-label={`Select ${p.name}`}
                          />
                          <div className="min-w-0 flex-1 text-sm">
                            <div className="flex items-start gap-2">
                              <p className="min-w-0 flex-1 font-medium text-gray-900">{p.name}</p>
                              {p.leadId ? (
                                <Link href={`/crm/${p.leadId}`} className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-medium text-emerald-700">
                                  Added ›
                                </Link>
                              ) : p.inCrm ? (
                                <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600">Already in CRM</span>
                              ) : null}
                            </div>
                            {p.area ? <p className="text-gray-500">{p.area}</p> : null}
                            <p className="mt-1 text-gray-800">{p.why}</p>
                            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-600">
                              {p.phone ? <span>{p.phone}</span> : null}
                              {p.email ? <span>{p.email}</span> : null}
                              {p.website ? (
                                <a href={href(p.website)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-[#2E7D45]">
                                  {host(p.website)} <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : null}
                              {!p.phone && !p.email && !p.website ? <span className="text-gray-400">No public contact found</span> : null}
                            </p>
                            {p.sources.length ? (
                              <p className="mt-0.5 truncate text-xs text-gray-400">
                                Source:{" "}
                                {p.sources.slice(0, 2).map((s, j) => (
                                  <a key={j} href={href(s)} target="_blank" rel="noopener noreferrer" className="mr-2 underline">
                                    {host(s)}
                                  </a>
                                ))}
                              </p>
                            ) : null}
                          </div>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </section>
      ) : null}

      {active?.status === "done" && (ticked.size > 0 || addedCount > 0) ? (
        <div className="fixed inset-x-0 bottom-16 z-20 mx-auto flex max-w-screen-sm gap-2 border-t border-gray-200 bg-white px-4 py-3">
          {addedCount > 0 ? (
            <button
              type="button"
              disabled={research !== null}
              onClick={() => void researchAll()}
              className="h-11 flex-1 rounded-md border border-[#2E7D45] text-sm font-medium text-[#2E7D45] disabled:opacity-50"
            >
              {research ? `Researching ${research.done}/${research.total}…` : `Research added (${addedCount})`}
            </button>
          ) : null}
          {ticked.size > 0 ? (
            <button
              type="button"
              disabled={adding}
              onClick={() => void addSelected()}
              className="h-11 flex-1 rounded-md bg-[#2E7D45] text-sm font-medium text-white disabled:opacity-50"
            >
              {adding ? "Adding…" : `Add selected (${ticked.size})`}
            </button>
          ) : null}
        </div>
      ) : null}
    </main>
  );
}
