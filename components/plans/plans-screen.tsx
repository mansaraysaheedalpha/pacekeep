"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ListPlus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { NotificationBellPresentation } from "@/components/notifications/notification-bell-presentation";
import { PlanCard, type PlanCardData } from "./plan-card";
import { NewPlanSheet } from "./new-plan-sheet";
import {
  useLocalPlansWithCounts,
  type GroupedLocalPlans,
} from "@/lib/local/hooks";

// L3 Slab 6: plan groups come from the local IndexedDB store via
// useLocalPlansWithCounts. The server-rendered current/upcoming/past
// props only seed the first paint; from then on, the hook re-derives
// groups from the local plans + targets stores on every change.

function seedGroup(p: PlanCardData, workspaceId: string) {
  return {
    id: p.id,
    workspaceId,
    name: p.name,
    startsOn: p.startsOn,
    endsOn: p.endsOn,
    archivedAt: p.archivedAt,
    totalTargets: p.totalTargets,
    doneTargets: p.doneTargets,
  };
}

export function PlansScreen({
  workspaceId,
  current,
  upcoming,
  past,
  unreadCount = 0,
  carryOverSource,
}: {
  workspaceId: string;
  current: PlanCardData | null;
  upcoming: PlanCardData[];
  past: PlanCardData[];
  unreadCount?: number;
  // Used by the New Plan sheet to auto-suggest dates and decide whether
  // to show the carry-over checkbox. Still a server prop in Slab 6.
  carryOverSource: {
    id: string;
    name: string;
    endsOn: string;
    unfinishedCount: number;
  } | null;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);

  const seed: GroupedLocalPlans = useMemo(
    () => ({
      current: current ? seedGroup(current, workspaceId) : null,
      upcoming: upcoming.map((p) => seedGroup(p, workspaceId)),
      past: past.map((p) => seedGroup(p, workspaceId)),
    }),
    [current, upcoming, past, workspaceId],
  );
  const { current: liveCurrent, upcoming: liveUpcoming, past: livePast } =
    useLocalPlansWithCounts(workspaceId, seed);

  const empty =
    !liveCurrent && liveUpcoming.length === 0 && livePast.length === 0;

  return (
    <main id="main" tabIndex={-1} className="flex min-h-screen flex-col bg-gray-50 pb-24">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-100 bg-gray-50/95 px-3 py-3 backdrop-blur">
        <Link
          href="/"
          aria-label="Back"
          className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-base font-semibold text-gray-900">Plans</h1>
        <NotificationBellPresentation unread={unreadCount} />
      </header>

      {empty ? (
        <section className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#2E7D45]/10 text-[#2E7D45]">
            <ListPlus className="h-7 w-7" aria-hidden />
          </div>
          <h2 className="text-lg font-semibold text-gray-900">No plans yet</h2>
          <p className="mt-2 max-w-xs text-sm text-gray-600">
            Create your first plan to start tracking targets. A plan is a time
            window — usually a month.
          </p>
          <Button onClick={() => setSheetOpen(true)} className="mt-6" size="lg">
            Create your first plan
          </Button>
        </section>
      ) : (
        <div className="space-y-6 px-5 pt-5">
          {liveCurrent ? (
            <Section title="Current">
              <PlanCard plan={liveCurrent} tone="active" />
            </Section>
          ) : null}

          {liveUpcoming.length > 0 ? (
            <Section title="Upcoming">
              <ul className="space-y-2.5">
                {liveUpcoming.map((p) => (
                  <li key={p.id}>
                    <PlanCard plan={p} tone="active" />
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {livePast.length > 0 ? (
            <Section title="Past">
              <ul className="space-y-2.5">
                {livePast.map((p) => (
                  <li key={p.id}>
                    <PlanCard plan={p} tone="muted" />
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>
      )}

      {!empty ? (
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="fixed bottom-6 right-5 z-20 grid h-14 w-14 place-items-center rounded-full bg-[#2E7D45] text-white shadow-lg shadow-emerald-900/25 transition-colors hover:bg-[#266b3a] active:bg-[#1f5a31]"
          aria-label="New plan"
        >
          <Plus className="h-6 w-6" />
        </button>
      ) : null}

      <NewPlanSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        previousPlan={
          carryOverSource
            ? {
                id: carryOverSource.id,
                name: carryOverSource.name,
                endsOn: carryOverSource.endsOn,
              }
            : null
        }
        unfinishedCount={carryOverSource?.unfinishedCount ?? 0}
      />
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
        {title}
      </h2>
      {children}
    </section>
  );
}
