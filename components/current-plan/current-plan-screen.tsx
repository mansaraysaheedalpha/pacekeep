"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, MoreVertical, Plus } from "lucide-react";

import { Wordmark } from "@/components/wordmark";
import { StatusSummary } from "./status-summary";
import { TargetCard } from "./target-card";
import {
  FilterChips,
  FILTERS,
  type FilterKey,
} from "./filter-chips";
import {
  NoTargetsForFilterState,
  PlanEmptyState,
} from "./plan-empty-state";
import { NewTargetSheet } from "./new-target-sheet";
import { targetKeys } from "./target-keys";
import {
  daysRemainingInPlan,
  formatDateRange,
  isDueThisWeek,
} from "@/lib/date";
import type { ClientMember, ClientPlan, ClientTarget } from "./types";

export function CurrentPlanScreen({
  workspaceName,
  plan,
  initialTargets,
  members,
  currentUserId,
}: {
  workspaceName: string;
  plan: ClientPlan;
  initialTargets: ClientTarget[];
  members: ClientMember[];
  currentUserId: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sheetOpen, setSheetOpen] = useState(false);

  const { data: targets = initialTargets } = useQuery({
    queryKey: targetKeys.planTargets(plan.id),
    queryFn: async () => initialTargets,
    initialData: initialTargets,
    staleTime: Number.POSITIVE_INFINITY, // server is the source of truth; mutations update cache directly
  });

  const counts = useMemo(() => {
    const result: Record<FilterKey, number> = {
      all: targets.length,
      mine: 0,
      "due-this-week": 0,
      blocked: 0,
      done: 0,
    };
    for (const t of targets) {
      if (t.ownerUserId === currentUserId) result.mine += 1;
      if (t.dueDate && isDueThisWeek(new Date(t.dueDate))) result["due-this-week"] += 1;
      if (t.status === "blocked") result.blocked += 1;
      if (t.status === "done") result.done += 1;
    }
    return result;
  }, [targets, currentUserId]);

  const filtered = useMemo(() => {
    return targets.filter((t) => {
      switch (filter) {
        case "all":
          return true;
        case "mine":
          return t.ownerUserId === currentUserId;
        case "due-this-week":
          return t.dueDate ? isDueThisWeek(new Date(t.dueDate)) : false;
        case "blocked":
          return t.status === "blocked";
        case "done":
          return t.status === "done";
      }
    });
  }, [targets, filter, currentUserId]);

  const remaining = daysRemainingInPlan(new Date(plan.endsOn));
  const remainingLabel =
    remaining > 0
      ? `${remaining} ${remaining === 1 ? "day" : "days"} remaining`
      : remaining === 0
        ? "Last day"
        : `Ended ${Math.abs(remaining)} ${Math.abs(remaining) === 1 ? "day" : "days"} ago`;

  function onCreated(t: ClientTarget) {
    queryClient.setQueryData<ClientTarget[]>(
      targetKeys.planTargets(plan.id),
      (prev) => (prev ? [...prev, t] : [t]),
    );
    // Refresh server data so a hard reload sees the same thing.
    router.refresh();
  }

  return (
    <main className="flex min-h-screen flex-col bg-gray-50 pb-24">
      <header className="sticky top-0 z-10 border-b border-gray-200 bg-white">
        <div className="flex items-center justify-between px-5 py-3">
          <div className="flex items-center gap-2">
            <Wordmark className="text-lg" />
            <span className="text-sm text-gray-400" aria-hidden>
              ·
            </span>
            <span className="text-sm font-medium text-gray-700">
              {workspaceName}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Notifications"
              className="grid h-10 w-10 place-items-center rounded-full text-gray-600 hover:bg-gray-100"
            >
              <Bell className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label="More"
              className="grid h-10 w-10 place-items-center rounded-full text-gray-600 hover:bg-gray-100"
            >
              <MoreVertical className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>

      <section className="px-5 pt-4">
        <h1 className="text-xl font-semibold text-gray-900">{plan.name}</h1>
        <p className="mt-0.5 text-sm text-gray-600">
          {formatDateRange(new Date(plan.startsOn), new Date(plan.endsOn))}
          <span className="mx-1.5 text-gray-300">·</span>
          {remainingLabel}
        </p>
        <div className="mt-2">
          <StatusSummary targets={targets} />
        </div>
      </section>

      <section className="mt-4 px-5">
        <FilterChips value={filter} counts={counts} onChange={setFilter} />
      </section>

      <section className="mt-4 flex flex-1 flex-col gap-2.5 px-5">
        {targets.length === 0 ? (
          <PlanEmptyState
            workspaceName={workspaceName}
            onAddFirst={() => setSheetOpen(true)}
          />
        ) : filtered.length === 0 ? (
          <NoTargetsForFilterState
            filterLabel={LABEL_FOR_NO_RESULTS[filter]}
          />
        ) : (
          filtered.map((t) => <TargetCard key={t.id} target={t} />)
        )}
      </section>

      <button
        type="button"
        onClick={() => setSheetOpen(true)}
        className="fixed bottom-6 right-5 z-20 grid h-14 w-14 place-items-center rounded-full bg-[#2E7D45] text-white shadow-lg shadow-emerald-900/20 transition-colors hover:bg-[#266b3a] active:bg-[#1f5a31]"
        aria-label="New target"
      >
        <Plus className="h-6 w-6" />
      </button>

      <NewTargetSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        planId={plan.id}
        members={members}
        onCreated={onCreated}
      />
    </main>
  );
}

const LABEL_FOR_NO_RESULTS: Record<FilterKey, string> = {
  all: "All",
  mine: "Mine",
  "due-this-week": "Due this week",
  blocked: "Blocked",
  done: "Done",
};

// Re-export so consumers don't need to grab both files.
export { FILTERS };
