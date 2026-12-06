"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { showToast } from "@/components/ui/toast";
import { deleteExperimentAction, saveExperimentAction } from "@/app/_actions/opportunities";
import { STAGE_LABEL } from "@/lib/crm/constants";
import {
  EXP_CHANNEL_LABEL,
  EXP_CHANNELS,
  EXP_OUTCOME_LABEL,
  EXP_OUTCOMES,
  EXP_STATUSES,
  experimentTally,
  type ExpChannel,
  type ExpOutcome,
  type ExpStatus,
} from "@/lib/opportunities/logic";

type Form = {
  name: string;
  hypothesis: string;
  segment: string;
  channel: string;
  method: string;
  startedOn: string;
  endsOn: string;
  status: string;
  resultNotes: string;
  outcome: string | null;
  leadIds: string[];
};
type LeadOpt = { id: string; company: string; stage: string };

const field = "mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-base";
const STATUS_LABEL: Record<string, string> = { planned: "Planned", running: "Running", done: "Done" };

export function ExperimentEditor({ id, initial, leads, isAdmin }: { id: string | null; initial: Form; leads: LeadOpt[]; isAdmin: boolean }) {
  const router = useRouter();
  const [f, setF] = useState<Form>(initial);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  const picked = useMemo(() => new Set(f.leadIds), [f.leadIds]);
  const byId = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
  const tally = experimentTally(f.leadIds.map((x) => byId.get(x)?.stage ?? "prospect"));
  const matches = q.trim()
    ? leads.filter((l) => !picked.has(l.id) && l.company.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8)
    : [];

  async function save() {
    setBusy(true);
    try {
      const r = await saveExperimentAction(id, {
        name: f.name,
        hypothesis: f.hypothesis,
        segment: f.segment,
        channel: f.channel as ExpChannel,
        method: f.method,
        startedOn: f.startedOn,
        endsOn: f.endsOn,
        status: f.status as ExpStatus,
        resultNotes: f.resultNotes,
        outcome: (f.outcome || null) as ExpOutcome | null,
        leadIds: f.leadIds,
      });
      if (!r.ok) return showToast({ kind: "error", message: r.error });
      showToast({ kind: "success", message: "Saved." });
      if (!id) router.replace(`/crm/experiments/${r.data.id}`);
      else router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!id || !window.confirm("Delete this experiment? The leads stay. This can't be undone.")) return;
    setBusy(true);
    const r = await deleteExperimentAction(id);
    setBusy(false);
    if (!r.ok) return showToast({ kind: "error", message: r.error });
    router.replace("/crm/experiments");
  }

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-28">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href="/crm/experiments" aria-label="Back to Experiments" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 truncate text-xl font-semibold text-gray-900">{id ? "Experiment" : "New experiment"}</h1>
        {id && isAdmin ? (
          <button type="button" onClick={remove} disabled={busy} aria-label="Delete" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
            <Trash2 className="h-4 w-4 text-gray-500" />
          </button>
        ) : null}
      </header>

      <div className="mx-5 mt-4 space-y-3 rounded-xl border border-gray-200 bg-white p-3 text-sm">
        <label className="block">
          <span className="text-gray-700">Name</span>
          <input value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={160} className={field} />
        </label>
        <label className="block">
          <span className="text-gray-700">Hypothesis</span>
          <textarea value={f.hypothesis} onChange={(e) => set("hypothesis", e.target.value)} rows={2} placeholder="If we…, then…" className={field} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-gray-700">Segment</span>
            <input value={f.segment} onChange={(e) => set("segment", e.target.value)} maxLength={200} placeholder="e.g. Guesthouses" className={field} />
          </label>
          <label className="block">
            <span className="text-gray-700">Channel</span>
            <select value={f.channel} onChange={(e) => set("channel", e.target.value)} className={field}>
              {EXP_CHANNELS.map((c) => <option key={c} value={c}>{EXP_CHANNEL_LABEL[c]}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-gray-700">Starts</span>
            <input type="date" value={f.startedOn} onChange={(e) => set("startedOn", e.target.value)} className={field} />
          </label>
          <label className="block">
            <span className="text-gray-700">Ends</span>
            <input type="date" value={f.endsOn} onChange={(e) => set("endsOn", e.target.value)} className={field} />
          </label>
          <label className="block">
            <span className="text-gray-700">Status</span>
            <select value={f.status} onChange={(e) => set("status", e.target.value)} className={field}>
              {EXP_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-gray-700">Outcome</span>
            <select value={f.outcome ?? ""} onChange={(e) => set("outcome", e.target.value || null)} className={field}>
              <option value="">Not yet</option>
              {EXP_OUTCOMES.map((o) => <option key={o} value={o}>{EXP_OUTCOME_LABEL[o]}</option>)}
            </select>
          </label>
        </div>
        <label className="block">
          <span className="text-gray-700">Method</span>
          <textarea value={f.method} onChange={(e) => set("method", e.target.value)} rows={2} placeholder="What exactly we'll do" className={field} />
        </label>
        <label className="block">
          <span className="text-gray-700">Result notes</span>
          <textarea value={f.resultNotes} onChange={(e) => set("resultNotes", e.target.value)} rows={3} className={field} />
        </label>
      </div>

      <section className="mx-5 mt-5">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Result</h2>
        <div className="grid grid-cols-4 gap-2 text-center">
          {[
            ["Leads", String(tally.total)],
            ["Won", String(tally.won)],
            ["Lost", String(tally.lost)],
            ["Win rate", tally.winRate === null ? "–" : `${tally.winRate}%`],
          ].map(([l, v]) => (
            <div key={l} className="rounded-xl border border-gray-200 bg-white px-2 py-2">
              <p className="text-xs text-gray-500">{l}</p>
              <p className="text-lg font-semibold tabular-nums text-gray-900">{v}</p>
            </div>
          ))}
        </div>
        <p className="mt-1 text-xs text-gray-500">{tally.open} still open. Win rate counts closed leads only.</p>
      </section>

      <section className="mx-5 mt-5">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Linked leads</h2>
        <div className="rounded-xl border border-gray-200 bg-white p-3 text-sm">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search leads to add" className={field} />
          {matches.length ? (
            <ul className="mt-1 divide-y divide-gray-100">
              {matches.map((l) => (
                <li key={l.id}>
                  <button type="button" onClick={() => { set("leadIds", [...f.leadIds, l.id]); setQ(""); }} className="flex w-full items-center justify-between py-2 text-left">
                    <span className="truncate">{l.company}</span>
                    <span className="text-xs text-gray-500">+ Add</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <ul className="mt-2 divide-y divide-gray-100">
            {f.leadIds.map((lid) => {
              const l = byId.get(lid);
              return (
                <li key={lid} className="flex items-center gap-2 py-2">
                  <Link href={`/crm/${lid}`} className="min-w-0 flex-1 truncate text-gray-900 hover:underline">{l?.company ?? "Lead"}</Link>
                  <span className="text-xs text-gray-500">{l ? STAGE_LABEL[l.stage as keyof typeof STAGE_LABEL] ?? l.stage : ""}</span>
                  <button type="button" onClick={() => set("leadIds", f.leadIds.filter((x) => x !== lid))} className="text-xs text-red-600">
                    Remove
                  </button>
                </li>
              );
            })}
            {f.leadIds.length === 0 ? <li className="py-2 text-gray-500">No leads linked yet.</li> : null}
          </ul>
        </div>
      </section>

      <div className="mx-5 mt-5">
        <Button type="button" onClick={save} disabled={busy || f.name.trim().length < 2} className="w-full">
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </main>
  );
}
