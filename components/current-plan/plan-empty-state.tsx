"use client";

import Link from "next/link";
import { ListChecks, Settings as SettingsIcon, UserCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PlanEmptyState({
  workspaceName,
  onAddFirst,
}: {
  workspaceName: string;
  onAddFirst: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#2E7D45]/10 text-[#2E7D45]">
        <ListChecks className="h-7 w-7" aria-hidden />
      </div>
      <h2 className="text-lg font-semibold text-gray-900">
        Welcome to {workspaceName} Plan Tracker
      </h2>
      <p className="mt-2 max-w-xs text-sm text-gray-600">
        This plan is empty for now. Add your first target — anything your team
        is aiming to finish this month.
      </p>
      <Button onClick={onAddFirst} className="mt-6" size="lg">
        Add your first target
      </Button>
    </div>
  );
}

export function NoTargetsForFilterState({
  filterLabel,
}: {
  filterLabel: string;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
      <p className="text-base font-medium text-gray-700">Nothing here</p>
      <p className="mt-1 max-w-xs text-sm text-gray-500">
        No targets match the "{filterLabel}" filter right now.
      </p>
    </div>
  );
}

export function ReadOnlyEmptyState() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
      <p className="text-base font-medium text-gray-700">No targets in this plan</p>
      <p className="mt-1 max-w-xs text-sm text-gray-500">
        This plan ended without any targets. It&apos;s now read-only.
      </p>
    </div>
  );
}

// Rendered as the body of the home page when the workspace has no plan
// for today (typically a brand-new workspace right after sign-up, or
// one whose last plan has ended). Primary CTA goes to /plans where the
// New Plan sheet lives; secondary links keep the user from being
// stranded with no nav.
export function NoCurrentPlanState({
  workspaceName,
}: {
  workspaceName?: string;
} = {}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#2E7D45]/10 text-[#2E7D45]">
        <ListChecks className="h-7 w-7" aria-hidden />
      </div>
      <h2 className="text-lg font-semibold text-gray-900">
        {workspaceName
          ? `Welcome to ${workspaceName}`
          : "No current plan"}
      </h2>
      <p className="mt-2 max-w-xs text-sm text-gray-600">
        Your team&apos;s workspace is ready. Create your first plan — a time
        window (usually a month) — to start tracking targets.
      </p>
      <Link
        href="/plans"
        className="mt-6 inline-flex h-12 items-center justify-center rounded-md bg-[#2E7D45] px-5 text-base font-medium text-white shadow-sm hover:bg-[#266b3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D45] focus-visible:ring-offset-2"
      >
        Create your first plan
      </Link>
      <div className="mt-8 flex items-center gap-5 text-sm">
        <Link
          href="/settings"
          className="inline-flex items-center gap-1.5 text-gray-600 hover:text-gray-900"
        >
          <SettingsIcon className="h-4 w-4" aria-hidden />
          Workspace settings
        </Link>
        <Link
          href="/profile"
          className="inline-flex items-center gap-1.5 text-gray-600 hover:text-gray-900"
        >
          <UserCircle className="h-4 w-4" aria-hidden />
          Profile
        </Link>
      </div>
    </div>
  );
}
