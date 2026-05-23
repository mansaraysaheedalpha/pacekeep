"use client";

import { useState } from "react";

import { NotificationBellPresentation } from "@/components/notifications/notification-bell-presentation";
import { NoCurrentPlanState } from "./plan-empty-state";
import { WelcomeCodeBanner } from "./welcome-code-banner";
import { WorkspacePill } from "./workspace-pill";
import {
  WorkspaceSwitcher,
  type WorkspaceMembership,
} from "./workspace-switcher";

// Home screen variant for workspaces that have no plans yet (brand-new
// workspaces right after sign-up, or workspaces whose last plan has
// ended). Renders the same workspace pill + bell chrome as
// CurrentPlanScreen so the user has clear nav, plus the WelcomeCodeBanner
// (admin only) and a real CTA via the updated NoCurrentPlanState.
//
// Deliberately doesn't render the hamburger / nav sheet — the empty
// state itself surfaces links to Settings and Profile inline, which is
// less hidden than a menu for a first-visit user.
export function NoPlanHome({
  workspaceId,
  workspaceName,
  workspaceMemberships,
  currentUserId,
  unreadCount = 0,
  welcomeCode = null,
}: {
  workspaceId: string;
  workspaceName: string;
  workspaceMemberships?: WorkspaceMembership[];
  currentUserId: string;
  unreadCount?: number;
  welcomeCode?: string | null;
}) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const canSwitch =
    !!workspaceMemberships && workspaceMemberships.length > 1;

  return (
    <main
      id="main"
      tabIndex={-1}
      className="flex min-h-screen flex-col bg-gray-50"
    >
      <header className="sticky top-0 z-10 border-b border-gray-100 bg-gray-50/95 backdrop-blur">
        <div className="flex items-center justify-between px-5 py-3">
          <WorkspacePill
            name={workspaceName}
            onClick={canSwitch ? () => setSwitcherOpen(true) : undefined}
          />
          <NotificationBellPresentation unread={unreadCount} />
        </div>
      </header>

      {welcomeCode ? (
        <WelcomeCodeBanner workspaceId={workspaceId} code={welcomeCode} />
      ) : null}

      <NoCurrentPlanState workspaceName={workspaceName} />

      {workspaceMemberships ? (
        <WorkspaceSwitcher
          open={switcherOpen}
          onClose={() => setSwitcherOpen(false)}
          currentWorkspaceId={workspaceId}
          currentUserId={currentUserId}
          workspaces={workspaceMemberships}
        />
      ) : null}
    </main>
  );
}
