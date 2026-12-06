"use client";

import Link from "next/link";
import { ArrowLeft, FlaskConical, Plus } from "lucide-react";

import { EXP_CHANNEL_LABEL, EXP_OUTCOME_LABEL, type ExpChannel, type ExpOutcome, type Tally } from "@/lib/opportunities/logic";

type Row = { id: string; name: string; status: string; channel: string; outcome: string | null; segment: string | null; tally: Tally };

const STATUS_LABEL: Record<string, string> = { planned: "Planned", running: "Running", done: "Done" };

export function ExperimentsScreen({ rows }: { rows: Row[] }) {
  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-28">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href="/crm" aria-label="Back to Sales" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 text-xl font-semibold text-gray-900">Experiments</h1>
        <Link href="/crm/experiments/new" className="flex items-center gap-1 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700">
          <Plus className="h-4 w-4" /> New
        </Link>
      </header>
      <p className="mx-5 mt-1 text-sm text-gray-600">Try one new way of selling at a time, link the leads, and see what wins.</p>

      <section className="mx-5 mt-4">
        {rows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-gray-300 bg-white p-3 text-sm text-gray-600">
            No experiments yet. Example: &quot;WhatsApp voice notes to 20 guesthouses get more meetings than text&quot;.
          </p>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {rows.map((e) => (
              <li key={e.id}>
                <Link href={`/crm/experiments/${e.id}`} className="flex items-start gap-3 px-3 py-2.5 hover:bg-gray-50">
                  <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-gray-900">{e.name}</span>
                    <span className="block truncate text-xs text-gray-500">
                      {EXP_CHANNEL_LABEL[e.channel as ExpChannel] ?? e.channel}
                      {e.segment ? ` · ${e.segment}` : ""} · {e.tally.total} lead{e.tally.total === 1 ? "" : "s"}
                      {e.tally.winRate !== null ? ` · ${e.tally.winRate}% won` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">
                    {e.outcome ? EXP_OUTCOME_LABEL[e.outcome as ExpOutcome] : STATUS_LABEL[e.status] ?? e.status}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
