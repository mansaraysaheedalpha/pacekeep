import Link from "next/link";
import { Suspense } from "react";
import { CalendarClock, ChevronRight, HelpCircle } from "lucide-react";

import { cn } from "@/lib/utils";
import { firstName, formatDueDate } from "@/lib/date";
import {
  formatMoney,
  isStale,
  LEAD_STAGES,
  OPEN_STAGES,
  STAGE_LABEL,
  STAGE_STYLE,
  type LeadStageValue,
} from "@/lib/crm/constants";
import type { LeadListRow, PipelineSummary } from "@/lib/db/queries/leads";
import type { ClientMember } from "@/components/current-plan/types";
import { AddLeadButton } from "./add-lead-button";
import { LeadSearch } from "./lead-search";
import { AssistantButton } from "./assistant-button";
import { FitBadge } from "./coach-section";

export type CrmFilterState = {
  stage: LeadStageValue | "open" | "all";
  mine: boolean;
  due: boolean;
  q: string;
  sort: "due" | "fit";
};

function hrefFor(f: CrmFilterState, patch: Partial<CrmFilterState>): string {
  const n = { ...f, ...patch };
  const p = new URLSearchParams();
  if (n.stage !== "open") p.set("stage", n.stage);
  if (n.mine) p.set("mine", "1");
  if (n.due) p.set("due", "1");
  if (n.q) p.set("q", n.q);
  if (n.sort === "fit") p.set("sort", "fit");
  const s = p.toString();
  return s ? `/crm?${s}` : "/crm";
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "shrink-0 rounded-full border px-3 py-1 text-sm",
        active ? "border-[#2E7D45] bg-[#2E7D45] text-white" : "border-gray-200 bg-white text-gray-700",
      )}
    >
      {children}
    </Link>
  );
}

export function CrmScreen({
  workspaceName,
  summary,
  leads,
  filter,
  members,
  currentUserId,
  openNewLead = false,
}: {
  workspaceName: string;
  summary: PipelineSummary;
  leads: LeadListRow[];
  filter: CrmFilterState;
  members: ClientMember[];
  currentUserId: string;
  openNewLead?: boolean;
}) {
  const openCount = OPEN_STAGES.reduce((n, s) => n + summary.byStage[s].count, 0);
  const openValue = OPEN_STAGES.reduce((n, s) => n + summary.byStage[s].value, 0);
  const won = summary.byStage.won;
  const lost = summary.byStage.lost;
  const winRate = won.count + lost.count === 0 ? null : Math.round((won.count / (won.count + lost.count)) * 100);
  const maxStage = Math.max(1, ...OPEN_STAGES.map((s) => summary.byStage[s].count));

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-24 lg:max-w-6xl">
      <header className="flex items-end justify-between px-5 pt-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{workspaceName}</p>
          <h1 className="text-2xl font-semibold text-gray-900">Sales</h1>
        </div>
        <div className="flex items-center gap-1">
          <Link href="/guide" aria-label="Guide: how to use Sales" className="grid h-10 w-10 place-items-center rounded-full text-gray-600 hover:bg-gray-100">
            <HelpCircle className="h-5 w-5" />
          </Link>
          <AddLeadButton members={members} currentUserId={currentUserId} autoOpen={openNewLead} />
        </div>
      </header>

      <nav aria-label="Sales tools" className="mt-3 flex gap-2 overflow-x-auto px-5 text-sm">
        <Link href="/crm/quick-add" className="shrink-0 rounded-md border border-[#2E7D45] bg-[#2E7D45]/5 px-3 py-1.5 font-medium text-[#2E7D45]">
          Quick add
        </Link>
        <Link href="/crm/insights" className="shrink-0 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-gray-700 hover:border-[#2E7D45]">
          Insights
        </Link>
        <Link href="/crm/prospector" className="shrink-0 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-gray-700 hover:border-[#2E7D45]">
          Find prospects
        </Link>
        <Link href="/crm/clients" className="shrink-0 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-gray-700 hover:border-[#2E7D45]">
          Clients
        </Link>
        <Link href="/crm/opportunities" className="shrink-0 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-gray-700 hover:border-[#2E7D45]">
          Opportunities
        </Link>
        <Link href="/crm/experiments" className="shrink-0 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-gray-700 hover:border-[#2E7D45]">
          Experiments
        </Link>
        <Link href="/crm/import" className="shrink-0 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-gray-700 hover:border-[#2E7D45]">
          Import CSV
        </Link>
        <a href="/api/crm/export" className="shrink-0 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-gray-700 hover:border-[#2E7D45]">
          Export CSV
        </a>
        <Link href="/crm/packages" className="shrink-0 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-gray-700 hover:border-[#2E7D45]">
          Service packages
        </Link>
      </nav>

      <section className="mx-5 mt-4 grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-gray-200 bg-white px-3 py-2.5">
          <div className="text-xs text-gray-500">Open leads</div>
          <div className="text-xl font-semibold tabular-nums">{openCount}</div>
          <div className="text-xs text-gray-500 tabular-nums">{formatMoney(openValue)} value</div>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white px-3 py-2.5">
          <div className="text-xs text-gray-500">Won</div>
          <div className="text-xl font-semibold tabular-nums text-[#2E7D45]">{won.count}</div>
          <div className="text-xs text-gray-500 tabular-nums">
            {formatMoney(won.value)}
            {winRate !== null ? ` · ${winRate}% win` : ""}
          </div>
        </div>
        <Link
          href={hrefFor(filter, { due: !filter.due })}
          className={cn(
            "rounded-xl border bg-white px-3 py-2.5",
            filter.due ? "border-[#2E7D45]" : "border-gray-200",
          )}
        >
          <div className="flex items-center gap-1 text-xs text-gray-500">
            <CalendarClock className="h-3 w-3" /> Follow-ups due
          </div>
          <div className={cn("text-xl font-semibold tabular-nums", summary.followUpsDue > 0 && "text-red-600")}>
            {summary.followUpsDue}
          </div>
          <div className="text-xs text-gray-500">{filter.due ? "Showing" : "Tap to view"}</div>
        </Link>
      </section>

      <section className="mx-5 mt-3 rounded-xl border border-gray-200 bg-white p-4">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Pipeline</h2>
        <ul className="space-y-1.5">
          {OPEN_STAGES.map((s) => {
            const c = summary.byStage[s];
            return (
              <li key={s}>
                <Link href={hrefFor(filter, { stage: s, due: false })} className="flex items-center gap-3 text-sm">
                  <span className="w-28 shrink-0 text-gray-700">{STAGE_LABEL[s]}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
                    <span
                      className="block h-full rounded-full bg-[#2E7D45]"
                      style={{ width: `${(c.count / maxStage) * 100}%` }}
                    />
                  </span>
                  <span className="w-8 text-right tabular-nums text-gray-900">{c.count}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <Suspense fallback={<div className="mx-5 mt-4 h-[42px] rounded-md border border-gray-300 bg-white" />}>
        <LeadSearch initial={filter.q} />
      </Suspense>

      <nav aria-label="Filter leads" className="mt-3 flex gap-2 overflow-x-auto px-5 pb-1">
        <Chip href={hrefFor(filter, { mine: !filter.mine })} active={filter.mine}>Mine</Chip>
        <Chip href={hrefFor(filter, { stage: "open", due: false })} active={filter.stage === "open" && !filter.due}>Open</Chip>
        {LEAD_STAGES.map((s) => (
          <Chip key={s} href={hrefFor(filter, { stage: s, due: false })} active={filter.stage === s && !filter.due}>
            {STAGE_LABEL[s]}
          </Chip>
        ))}
        <Chip href={hrefFor(filter, { stage: "all", due: false })} active={filter.stage === "all" && !filter.due}>All</Chip>
        <Chip href={hrefFor(filter, { sort: filter.sort === "fit" ? "due" : "fit" })} active={filter.sort === "fit"}>Sort by fit</Chip>
      </nav>

      <section className="mt-3 px-5">
        {leads.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white p-6 text-center">
            <p className="font-medium text-gray-900">No leads here</p>
            <p className="mt-1 text-sm text-gray-500">
              Add the businesses you&apos;re targeting and move them through the pipeline as you talk to them.
            </p>
            <Link href="/crm/quick-add" className="mt-3 inline-block rounded-md bg-[#2E7D45] px-4 py-2 text-sm font-medium text-white">
              Quick add your prospect list
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white lg:grid lg:grid-cols-2 lg:divide-y-0">
            {leads.map((l) => {
              const due = l.nextFollowUpOn ? formatDueDate(l.nextFollowUpOn) : null;
              return (
                <li key={l.id} className="lg:border-b lg:border-gray-100 lg:odd:border-r">
                  <Link href={`/crm/${l.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-gray-50">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate font-medium text-gray-900">{l.company}</p>
                        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", STAGE_STYLE[l.stage])}>
                          {STAGE_LABEL[l.stage]}
                        </span>
                        {l.qualification ? <FitBadge score={l.qualification.score} /> : null}
                      </div>
                      <p className="truncate text-xs text-gray-500">
                        {[l.contactName, l.industry, l.owner ? firstName(l.owner.name) : "Unassigned"]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {due && l.stage !== "won" && l.stage !== "lost" ? (
                        <p className={cn("mt-0.5 text-xs", due.tone === "danger" ? "text-red-600" : due.tone === "warn" ? "text-amber-700" : "text-gray-500")}>
                          Follow up: {due.text}
                          {l.nextAction ? ` — ${l.nextAction}` : ""}
                        </p>
                      ) : null}
                      {l.stage !== "won" && l.stage !== "lost" && isStale(l.updatedAt) ? (
                        <p className="mt-0.5 text-xs font-medium text-red-600">Going cold: no activity in over a week</p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1 text-sm tabular-nums text-gray-700">
                      {l.value !== null ? formatMoney(l.value) : null}
                      <ChevronRight className="h-4 w-4 text-gray-400" />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <AssistantButton />
    </main>
  );
}
