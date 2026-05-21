"use client";

import Link from "next/link";
import { Archive, Lock } from "lucide-react";
import { formatDateRange } from "@/lib/date";
import { cn } from "@/lib/utils";

export type PlanCardData = {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  archivedAt: string | null;
  totalTargets: number;
  doneTargets: number;
};

export function PlanCard({
  plan,
  tone = "active",
}: {
  plan: PlanCardData;
  tone?: "active" | "muted";
}) {
  const muted = tone === "muted";
  const dateRange = formatDateRange(new Date(plan.startsOn), new Date(plan.endsOn));
  const archived = !!plan.archivedAt;

  return (
    <Link
      href={`/plans/${plan.id}`}
      className={cn(
        "block rounded-2xl border p-4 transition-colors",
        muted
          ? "border-gray-200 bg-gray-50 hover:bg-gray-100"
          : "border-gray-200 bg-white hover:border-gray-300 active:bg-gray-50",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <p
            className={cn(
              "text-base font-semibold leading-snug",
              muted ? "text-gray-700" : "text-gray-900",
            )}
          >
            {plan.name}
          </p>
          <p className="mt-0.5 text-sm text-gray-500">{dateRange}</p>
        </div>
        {archived ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
            <Archive className="h-3 w-3" />
            Archived
          </span>
        ) : muted ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
            <Lock className="h-3 w-3" />
            Read-only
          </span>
        ) : null}
      </div>
      <div className="mt-3 flex items-center justify-between text-sm">
        <span className="text-gray-600">
          {plan.totalTargets === 0 ? (
            <span className="text-gray-400">Empty — start adding targets</span>
          ) : (
            <>
              <span className="font-medium text-gray-800">
                {plan.doneTargets}
              </span>{" "}
              of <span className="font-medium text-gray-800">{plan.totalTargets}</span>{" "}
              {muted ? "completed" : "done"}
            </>
          )}
        </span>
      </div>
    </Link>
  );
}
