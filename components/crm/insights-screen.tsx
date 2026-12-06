"use client";

import Link from "next/link";
import { ArrowLeft, Sparkles } from "lucide-react";

import type { Insights } from "@/lib/crm/insights";
import { formatMoney, STAGE_LABEL } from "@/lib/crm/constants";
import { AssistantButton, askAssistant } from "./assistant-button";

const PERIOD_LABEL = { month: "This month", quarter: "This quarter", all: "All time" } as const;

function money(v: number | null) {
  return v === null ? "–" : `SLE ${formatMoney(v)}`;
}

function Card({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-3 py-2.5">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums text-gray-900">{value}</p>
      {sub ? <p className="text-xs text-gray-500">{sub}</p> : null}
    </div>
  );
}

function Bars({ rows }: { rows: { label: string; value: number; text: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-2 text-sm">
          <span className="truncate text-gray-700">{r.label}</span>
          <span className="h-2.5 rounded-full bg-gray-100">
            <span className="block h-2.5 rounded-full bg-[#2E7D45]" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="text-right tabular-nums text-gray-600">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mx-5 mt-5">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h2>
      <div className="rounded-xl border border-gray-200 bg-white p-3">{children}</div>
    </section>
  );
}

export function InsightsScreen({ data, mine }: { data: Insights; mine: boolean }) {
  const t = data.totals;
  const q = (p: string, m: boolean) => `/crm/insights?period=${p}${m ? "&mine=1" : ""}`;
  const empty = t.leads === 0;

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-28">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href="/crm" aria-label="Back to Sales" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 text-xl font-semibold text-gray-900">Insights</h1>
      </header>

      <div className="mt-3 flex flex-wrap gap-2 px-5 text-sm">
        {(Object.keys(PERIOD_LABEL) as (keyof typeof PERIOD_LABEL)[]).map((p) => (
          <Link
            key={p}
            href={q(p, mine)}
            className={`rounded-full border px-3 py-1 ${data.period === p ? "border-[#2E7D45] bg-[#2E7D45]/5 text-[#2E7D45]" : "border-gray-200 bg-white text-gray-700"}`}
          >
            {PERIOD_LABEL[p]}
          </Link>
        ))}
        <Link href={q(data.period, !mine)} className="ml-auto rounded-full border border-gray-200 bg-white px-3 py-1 text-gray-700">
          {mine ? "My leads" : "Whole team"} ⇄
        </Link>
      </div>

      <div className="mx-5 mt-3">
        <button
          type="button"
          onClick={() =>
            askAssistant(
              `Look at our sales numbers (${PERIOD_LABEL[data.period].toLowerCase()}, ${mine ? "my leads" : "whole team"}) and tell me the 3 most important things and what I should do this week.`,
              "analyst",
            )
          }
          className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[#2E7D45] text-sm font-medium text-white"
        >
          <Sparkles className="h-4 w-4" /> Ask the analyst
        </button>
      </div>

      {empty ? (
        <p className="mx-5 mt-4 rounded-xl border border-dashed border-gray-300 bg-white px-3 py-3 text-sm text-gray-600">
          No leads yet. Add prospects with Quick add or Find prospects, move them through the stages, and the numbers will appear here.
        </p>
      ) : null}

      <div className="mx-5 mt-4 grid grid-cols-2 gap-2">
        <Card label="Open pipeline" value={money(t.openValue)} sub={`${t.openLeads} open leads${t.openWithoutValue ? `, ${t.openWithoutValue} without a value` : ""}`} />
        <Card label="Weighted forecast" value={money(t.weightedForecast)} sub="Pipeline × chance of closing" />
        <Card label={`Won · ${PERIOD_LABEL[data.period].toLowerCase()}`} value={money(t.wonValue)} sub={`${t.won} deal${t.won === 1 ? "" : "s"}`} />
        <Card label="Win rate" value={t.winRate === null ? "–" : `${t.winRate}%`} sub={`${t.won} won · ${t.lost} lost`} />
        <Card label="Average deal" value={money(t.avgDeal)} sub={t.avgDaysToWin === null ? undefined : `${t.avgDaysToWin} days to win`} />
        <Card
          label={`Cash collected · ${PERIOD_LABEL[data.period].toLowerCase()}`}
          value={data.cashCollected.byCurrency.length ? data.cashCollected.byCurrency.map((c) => `${c.currency} ${formatMoney(c.total)}`).join(" + ") : "–"}
          sub={`${data.cashCollected.count} payment${data.cashCollected.count === 1 ? "" : "s"}`}
        />
        <Card
          label="Owed"
          value={data.owed.length ? data.owed.map((c) => `${c.currency} ${formatMoney(c.total)}`).join(" + ") : "–"}
          sub="Unpaid on issued invoices"
        />
        <Card
          label="Overdue"
          value={data.overdue.length ? data.overdue.map((c) => `${c.currency} ${formatMoney(c.total)}`).join(" + ") : "–"}
          sub={`${data.overdue.reduce((a, c) => a + c.count, 0)} overdue invoice${data.overdue.reduce((a, c) => a + c.count, 0) === 1 ? "" : "s"}`}
        />
        <Card label="New leads" value={String(t.newLeads)} sub={t.goingCold ? `${t.goingCold} open leads going cold` : "None going cold"} />
      </div>

      <Section title="Pipeline by stage">
        <Bars rows={data.pipeline.map((p) => ({ label: STAGE_LABEL[p.stage], value: p.count, text: `${p.count} · ${money(p.value)}` }))} />
      </Section>

      <Section title="Average days in each stage">
        {data.timeInStage.some((s) => s.avgDays !== null) ? (
          <Bars rows={data.timeInStage.map((s) => ({ label: STAGE_LABEL[s.stage], value: s.avgDays ?? 0, text: s.avgDays === null ? "–" : `${s.avgDays} d` }))} />
        ) : (
          <p className="text-sm text-gray-500">Appears once leads start moving between stages.</p>
        )}
      </Section>

      <Section title="Won by month">
        <Bars rows={data.wonByMonth.map((m) => ({ label: m.month, value: m.value, text: `${m.won} · ${money(m.value)}` }))} />
      </Section>

      <Section title="Lead sources">
        {data.sources.length ? (
          <ul className="divide-y divide-gray-100 text-sm">
            {data.sources.map((s) => (
              <li key={s.source} className="flex items-center gap-2 py-1.5">
                <span className="min-w-0 flex-1 truncate text-gray-800">{s.source}</span>
                <span className="tabular-nums text-gray-600">
                  {s.leads} leads · {s.won} won{s.wonValue ? ` · ${money(s.wonValue)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500">No new leads in this period.</p>
        )}
      </Section>

      <Section title="Why deals were lost">
        {data.lostReasons.length ? (
          <Bars rows={data.lostReasons.map((r) => ({ label: r.reason, value: r.count, text: String(r.count) }))} />
        ) : (
          <p className="text-sm text-gray-500">No lost deals in this period.</p>
        )}
      </Section>

      <p className="mx-5 mt-4 text-xs text-gray-400">{data.notes.join(" ")}</p>

      <AssistantButton />
    </main>
  );
}
