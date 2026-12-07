"use client";

import { useState } from "react";
import Link from "next/link";
import { Users } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { NotificationBellPresentation } from "@/components/notifications/notification-bell-presentation";
import { NewTeamSheet } from "@/components/settings/new-team-sheet";
import { WelcomeCodeBanner } from "./welcome-code-banner";
import { WorkspacePill } from "./workspace-pill";
import {
  WorkspaceSwitcher,
  type WorkspaceMembership,
} from "./workspace-switcher";

// First-run home for workspaces with zero teams. Replaces the v1
// "Create your first plan" empty state for v2: teams are the unit of
// organization, so the only primary action a brand-new workspace
// surfaces is "Create your first team". Plans, targets, tasks, and
// digests are downstream of that choice and would just create CTA
// ambiguity here.
//
// Workspace admins see the invite-code banner above the empty state
// so they can share access in the same screen they were going to be
// in anyway. Bottom-nav handles the rest of the navigation surface.
export function NoTeamsHome({
  workspaceId,
  workspaceName,
  workspaceMemberships,
  currentUserId,
  currentUserName,
  unreadCount = 0,
  welcomeCode = null,
  isAdmin,
}: {
  workspaceId: string;
  workspaceName: string;
  workspaceMemberships?: WorkspaceMembership[];
  currentUserId: string;
  currentUserName: string;
  unreadCount?: number;
  welcomeCode?: string | null;
  isAdmin: boolean;
}) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);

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

      <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#2E7D45]/10 text-[#2E7D45]">
          <Users className="h-7 w-7" aria-hidden />
        </div>
        <h2 className="text-lg font-semibold text-gray-900">
          Welcome to {workspaceName}
        </h2>
        <p className="mt-2 max-w-xs text-sm text-gray-600">
          {isAdmin
            ? "Start by creating a team — Engineering, Marketing, Ops, anything. Projects and tasks live inside teams."
            : "An admin hasn't set up any teams yet. Once they do, you'll see your work here."}
        </p>
        {isAdmin ? (
          <Button onClick={() => setNewOpen(true)} className="mt-6" size="lg">
            Create your first team
          </Button>
        ) : null}
      </div>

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
