"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { NewTeamSheet } from "./new-team-sheet";

export type SettingsTeam = {
  id: string;
  name: string;
  slug: string;
  memberCount: number;
  targetCount: number;
  archivedAt: string | null;
};

// Teams section of the workspace settings screen.
//
// Read access: every workspace member sees the list (so non-admins can
// still find the team detail page their teammates linked them to).
// Create access: workspace admins only — gated server-side too; the
// "New team" button is hidden for non-admins.

export function TeamsSection({
  teams,
  isAdmin,
}: {
  teams: SettingsTeam[];
  isAdmin: boolean;
}) {
  const [newOpen, setNewOpen] = useState(false);
  const active = teams.filter((t) => !t.archivedAt);
  const archived = teams.filter((t) => t.archivedAt);

  return (
    <section className="mt-5 px-5">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
        Teams
      </h2>

      {active.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white px-4 py-6 text-center">
          <Users className="mx-auto h-5 w-5 text-gray-400" />
          <p className="mt-2 text-sm font-medium text-gray-900">
            No teams yet
          </p>
          <p className="mt-0.5 text-xs text-gray-500">
            {isAdmin
              ? "Create a team to group members and projects by function (engineering, marketing, ops…)."
              : "An admin hasn't created any teams yet."}
          </p>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          {active.map((t, i) => (
            <li
              key={t.id}
              className={cn(i !== 0 && "border-t border-gray-100")}
            >
              <Link
                href={`/settings/teams/${t.id}`}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-gray-50"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-900">
                    {t.name}
                  </p>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {t.memberCount}{" "}
                    {t.memberCount === 1 ? "member" : "members"}
                    {" · "}
                    {t.targetCount}{" "}
                    {t.targetCount === 1 ? "project" : "projects"}
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {isAdmin ? (
        <div className="mt-3">
          <Button size="md" onClick={() => setNewOpen(true)}>
            + New team
          </Button>
        </div>
      ) : null}

      {archived.length > 0 ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-medium text-gray-600 hover:text-gray-800">
            Show archived ({archived.length})
          </summary>
          <ul className="mt-2 overflow-hidden rounded-2xl border border-gray-200 bg-gray-50">
            {archived.map((t, i) => (
              <li
                key={t.id}
                className={cn(
                  "flex items-center justify-between px-4 py-3",
                  i !== 0 && "border-t border-gray-200",
                )}
              >
                <span className="text-sm text-gray-500 line-through">
                  {t.name}
                </span>
                <span className="text-xs text-gray-400">archived</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {isAdmin ? (
        <NewTeamSheet open={newOpen} onClose={() => setNewOpen(false)} />
      ) : null}
    </section>
  );
}
