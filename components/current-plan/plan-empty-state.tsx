"use client";

import { ListChecks } from "lucide-react";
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

export function NoCurrentPlanState() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-gray-100 text-gray-400">
        <ListChecks className="h-7 w-7" aria-hidden />
      </div>
      <h2 className="text-lg font-semibold text-gray-900">No current plan</h2>
      <p className="mt-2 max-w-xs text-sm text-gray-600">
        Your workspace doesn&apos;t have a plan covering today. Plan management
        is coming in the next slice.
      </p>
    </div>
  );
}
