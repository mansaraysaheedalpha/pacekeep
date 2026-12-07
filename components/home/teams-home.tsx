"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Plus, Users } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { NotificationBellPresentation } from "@/components/notifications/notification-bell-presentation";
import { WelcomeCodeBanner } from "@/components/current-plan/welcome-code-banner";
import { WorkspacePill } from "@/components/current-plan/workspace-pill";
import {
  WorkspaceSwitcher,
  type WorkspaceMembership,
} from "@/components/current-plan/workspace-switcher";
import { NewTeamSheet } from "@/components/settings/new-team-sheet";

// v2 home screen for workspaces that have at least one active team.
// Replaces the v1 CurrentPlanScreen / NoPlanHome combo — those were
// plan-first surfaces that didn't fit the v2 mental model (teams own
// targets, targets carry their own cadence, plans are an optional
// historical grouping).
//
// The screen is intentionally minimal: invite-code banner up top for
// admins, then a tap-through list of teams with the only counts that
// matter (members + active targets). "+ New team" sits below the list
// for admins. Drill-in goes to /settings/teams/<id>, where the existing
// team-detail surface owns target creation, member ops, archive, etc.

export type TeamsHomeRow = {
  id: string;
  name: string;
  memberCount: number;
  targetCount: number;
};

export function TeamsHome({
  workspaceId,
  workspaceName,
  workspaceMemberships,
  currentUserId,
  currentUserName,
  unreadCount = 0,
  welcomeCode = null,
  isAdmin,
  teams,
}: {
  workspaceId: string;
  workspaceName: string;
  workspaceMemberships?: WorkspaceMembership[];
  currentUserId: string;
  // For the header avatar fallback initial. Empty string is allowed
  // for callers that don't know the name (Avatar handles it).
  currentUserName: string;
  unreadCount?: number;
  welcomeCode?: string | null;
  isAdmin: boolean;
  teams: TeamsHomeRow[];
}) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  // The pill is now ALWAYS clickable — even with a single workspace —
  // because the switcher sheet doubles as the entry point for creating
  // and joining other workspaces. Gating it on length > 1 hid every
  // multi-workspace affordance behind a state the user had no path to
  // reach.

  return (
    <main
      id="main"
      tabIndex={-1}
      className="flex min-h-screen flex-col bg-gray-50"
    >
      <header className="sticky top-0 z-10 border-b border-gray-100 bg-gray-50/95 backdrop-blur">
        <div className="flex items-center justify-between gap-2 px-5 py-3">
          <WorkspacePill
            name={workspaceName}
            onClick={() => setSwitcherOpen(true)}
          />
          <div className="flex items-center gap-1">
            <Link
              href="/notifications"
              aria-label="Notifications"
              className="grid h-10 w-10 place-items-center rounded-full hover:bg-gray-100"
            >
              <NotificationBellPresentation unread={unreadCount} />
            </Link>
            <Link
              href="/profile"
              aria-label="Profile"
              className="grid h-10 w-10 place-items-center rounded-full hover:bg-gray-100"
            >
              <Avatar name={currentUserName} size="sm" />
            </Link>
          </div>
        </div>
      </header>

      {welcomeCode ? (
        <WelcomeCodeBanner
          workspaceId={workspaceId}
          workspaceName={workspaceName}
          code={welcomeCode}
        />
      ) : null}

      <section className="mt-5 px-5">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
          Your teams
        </h2>
        <ul className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          {teams.map((t, i) => (
            <li
              key={t.id}
              className={cn(i !== 0 && "border-t border-gray-100")}
            >
              <Link
                href={`/settings/teams/${t.id}`}
                className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-gray-50"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#2E7D45]/10 text-[#2E7D45]">
                    <Users className="h-4 w-4" aria-hidden />
                  </div>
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
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />
              </Link>
            </li>
          ))}
        </ul>

        {isAdmin ? (
          <div className="mt-3">
            <Button
              size="md"
              variant="secondary"
              onClick={() => setNewOpen(true)}
            >
              <Plus className="mr-1 h-4 w-4" aria-hidden />
              New team
            </Button>
          </div>
        ) : null}
      </section>

      {workspaceMemberships ? (
        <WorkspaceSwitcher
          open={switcherOpen}
          onClose={() => setSwitcherOpen(false)}
          currentWorkspaceId={workspaceId}
          currentUserId={currentUserId}
          workspaces={workspaceMemberships}
        />
      ) : null}

      {isAdmin ? (
        <NewTeamSheet open={newOpen} onClose={() => setNewOpen(false)} />
      ) : null}
    </main>
  );
}
