"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Archive,
  CalendarDays,
  ListChecks,
  Menu,
  MoreVertical,
  Plus,
  Settings,
  User,
} from "lucide-react";

import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { NotificationBellPresentation } from "@/components/notifications/notification-bell-presentation";
import { InstallHintBanner } from "@/components/install-hint-banner";
import { WelcomeCodeBanner } from "./welcome-code-banner";
import { StatCards } from "./stat-cards";
import { TargetCard } from "./target-card";
import { WorkspacePill } from "./workspace-pill";
import {
  WorkspaceSwitcher,
  type WorkspaceMembership,
} from "./workspace-switcher";
import {
  FilterChips,
  FILTERS,
  type FilterKey,
} from "./filter-chips";
import {
  NoTargetsForFilterState,
  PlanEmptyState,
  ReadOnlyEmptyState,
} from "./plan-empty-state";
import { NewTargetSheet } from "./new-target-sheet";
import { daysRemainingInPlan, isDueThisWeek } from "@/lib/date";
import { archivePlanAction } from "@/app/_actions/plans";
import { useLocalTargetsForPlan } from "@/lib/local/hooks";
import type { LocalTarget } from "@/lib/local/types";
import type { ClientMember, ClientPlan, ClientTarget } from "./types";

// L3 Slab 5: the target list is read from the IndexedDB local store
// (via useLocalTargetsForPlan), not from TanStack Query. The server-
// rendered `initialTargets` prop only seeds the first paint; from then
// on, the local store is the source of truth. Mutations write through
// the L2 dispatcher → local store → this hook re-renders.

function seedLocalFromClient(t: ClientTarget): LocalTarget {
  return {
    ...t,
    createdBy: null,
    carriedOverFrom: null,
  };
}

export type CurrentPlanScreenProps = {
  workspaceName: string;
  workspaceMemberships?: WorkspaceMembership[]; // for the switcher (length 1+)
  plan: ClientPlan;
  initialTargets: ClientTarget[];
  members: ClientMember[];
  currentUserId: string;
  readOnly?: boolean;
  // "home" — shows workspace pill + bell + hamburger; back link goes nowhere
  // "detail" — shows back arrow + workspace name + kebab (with archive)
  headerVariant?: "home" | "detail";
  backHref?: string;
  unreadCount?: number;
  // Admin-only, home-variant-only. Shown until dismissed (localStorage).
  welcomeCode?: string | null;
};

export function CurrentPlanScreen({
  workspaceName,
  workspaceMemberships,
  plan,
  initialTargets,
  members,
  currentUserId,
  readOnly = false,
  headerVariant = "home",
  backHref = "/plans",
  unreadCount = 0,
  welcomeCode = null,
}: CurrentPlanScreenProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [kebabOpen, setKebabOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);

  const seed = useMemo(
    () => initialTargets.map(seedLocalFromClient),
    [initialTargets],
  );
  const targets = useLocalTargetsForPlan(plan.id, seed);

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

  // The L2 dispatcher's predicted-apply (Slab 2) writes the new target
  // to the local store, and useLocalTargetsForPlan re-renders this
  // component automatically. No manual cache write needed here.
  function onCreated(_t: ClientTarget) {
    router.refresh();
  }

  async function onArchive() {
    setArchiveConfirmOpen(false);
    const res = await archivePlanAction(plan.id);
    if (res.ok) {
      router.replace("/plans");
      router.refresh();
    }
  }

  const canSwitch =
    !!workspaceMemberships && workspaceMemberships.length > 1;

  return (
    <main id="main" tabIndex={-1} className="flex min-h-screen flex-col bg-gray-50 pb-24">
      <header className="sticky top-0 z-10 border-b border-gray-100 bg-gray-50/95 backdrop-blur">
        {headerVariant === "home" ? (
          <div className="flex items-center justify-between px-5 py-3">
            <WorkspacePill
              name={workspaceName}
              onClick={canSwitch ? () => setSwitcherOpen(true) : undefined}
            />
            <div className="flex items-center gap-1">
              <NotificationBellPresentation unread={unreadCount} />
              <button
                type="button"
                aria-label="Menu"
                onClick={() => setNavOpen(true)}
                className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
              >
                <Menu className="h-5 w-5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 px-3 py-3">
            <Link
              href={backHref}
              aria-label="Back"
              className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <span className="flex-1 truncate text-center text-sm font-medium text-gray-700">
              {workspaceName}
            </span>
            <button
              type="button"
              aria-label="Plan menu"
              onClick={() => setKebabOpen(true)}
              className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
            >
              <MoreVertical className="h-5 w-5" />
            </button>
          </div>
        )}
      </header>

      <section className="px-5 pt-5">
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-gray-900">
          {plan.name}
        </h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-gray-500">
          <span>{remainingLabel}</span>
          {readOnly ? (
            <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
              Read-only
            </span>
          ) : null}
        </p>
      </section>

      {headerVariant === "home" && welcomeCode ? (
        <WelcomeCodeBanner workspaceId={plan.workspaceId} code={welcomeCode} />
      ) : null}

      {headerVariant === "home" ? <InstallHintBanner /> : null}

      <section className="mt-5 px-5">
        <StatCards targets={targets} />
      </section>

      <section className="mt-5 px-5">
        <FilterChips value={filter} onChange={setFilter} />
      </section>

      <section className="mt-4 flex flex-1 flex-col gap-2.5 px-5">
        {targets.length === 0 ? (
          readOnly ? (
            <ReadOnlyEmptyState />
          ) : (
            <PlanEmptyState
              workspaceName={workspaceName}
              onAddFirst={() => setSheetOpen(true)}
            />
          )
        ) : filtered.length === 0 ? (
          <NoTargetsForFilterState filterLabel={LABEL_FOR_NO_RESULTS[filter]} />
        ) : (
          filtered.map((t) => <TargetCard key={t.id} target={t} />)
        )}
      </section>

      {readOnly ? null : (
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="fixed bottom-6 right-5 z-20 grid h-14 w-14 place-items-center rounded-full bg-[#2E7D45] text-white shadow-lg shadow-emerald-900/25 transition-colors hover:bg-[#266b3a] active:bg-[#1f5a31]"
          aria-label="New target"
        >
          <Plus className="h-6 w-6" />
        </button>
      )}

      {readOnly ? null : (
        <NewTargetSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          planId={plan.id}
          workspaceId={plan.workspaceId}
          currentUserId={currentUserId}
          members={members}
          onCreated={onCreated}
        />
      )}

      {workspaceMemberships ? (
        <WorkspaceSwitcher
          open={switcherOpen}
          onClose={() => setSwitcherOpen(false)}
          currentWorkspaceId={plan.workspaceId}
          currentUserId={currentUserId}
          workspaces={workspaceMemberships}
        />
      ) : null}

      {/* Top-bar hamburger sheet: Plans / Settings / Profile */}
      <Sheet open={navOpen} onClose={() => setNavOpen(false)} title="Menu">
        <ul className="space-y-1">
          <li>
            <Link
              href="/my-tasks"
              onClick={() => setNavOpen(false)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium text-gray-800 hover:bg-gray-50"
            >
              <ListChecks className="h-4 w-4 text-gray-500" />
              My tasks
            </Link>
          </li>
          <li>
            <Link
              href="/plans"
              onClick={() => setNavOpen(false)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium text-gray-800 hover:bg-gray-50"
            >
              <CalendarDays className="h-4 w-4 text-gray-500" />
              All plans
            </Link>
          </li>
          <li>
            <Link
              href="/settings"
              onClick={() => setNavOpen(false)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium text-gray-800 hover:bg-gray-50"
            >
              <Settings className="h-4 w-4 text-gray-500" />
              Workspace settings
            </Link>
          </li>
          <li>
            <Link
              href="/profile"
              onClick={() => setNavOpen(false)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium text-gray-800 hover:bg-gray-50"
            >
              <User className="h-4 w-4 text-gray-500" />
              Profile
            </Link>
          </li>
        </ul>
      </Sheet>

      {/* Plan-detail kebab: archive (active plans only) */}
      <Sheet open={kebabOpen} onClose={() => setKebabOpen(false)} title="Plan menu">
        <ul className="space-y-1">
          {readOnly ? (
            <li className="px-3 py-2 text-sm text-gray-500">
              This plan has ended. No actions available.
            </li>
          ) : (
            <li>
              <button
                type="button"
                onClick={() => {
                  setKebabOpen(false);
                  setArchiveConfirmOpen(true);
                }}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium text-gray-800 hover:bg-gray-50"
              >
                <Archive className="h-4 w-4 text-gray-500" />
                Archive plan
              </button>
            </li>
          )}
        </ul>
      </Sheet>

      <Sheet
        open={archiveConfirmOpen}
        onClose={() => setArchiveConfirmOpen(false)}
        title="Archive this plan?"
      >
        <p className="text-sm text-gray-600">
          The plan will move to the Past section and become read-only. Existing
          targets aren&apos;t deleted.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={() => setArchiveConfirmOpen(false)}
          >
            Cancel
          </Button>
          <Button type="button" className="flex-1" onClick={onArchive}>
            Archive
          </Button>
        </div>
      </Sheet>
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

export { FILTERS };
