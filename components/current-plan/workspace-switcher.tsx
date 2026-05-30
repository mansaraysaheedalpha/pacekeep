"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Check, KeyRound, Plus } from "lucide-react";

import { Sheet } from "@/components/ui/sheet";
import { Avatar } from "@/components/ui/avatar";
import { switchWorkspaceAction } from "@/app/_actions/workspaces";
import { flushPageCache } from "@/lib/pwa/offline";
import { clearLocalForUser } from "@/lib/local/store";
import { JoinWorkspaceSheet } from "@/components/profile/join-workspace-sheet";
import { NewWorkspaceSheet } from "@/components/workspace/new-workspace-sheet";

export type WorkspaceMembership = {
  workspaceId: string;
  name: string;
  role: "admin" | "member";
};

// Single workspace menu surfaced from tapping the WorkspacePill in any
// home header. Three sections:
//
//   1. List the user's workspaces. Tap a non-current one to switch.
//   2. "+ New workspace" — gated by "admin in at least one existing
//      workspace". Members across multiple workspaces can switch but
//      can't promote themselves to admin by creating a new tenant.
//      Per user direction: pure members must sign up again to create.
//   3. "Join with code" — always available; pasting a join code adds
//      the user to that workspace as a member.
//
// The pill that opens this sheet is now always clickable (even with a
// single workspace) so create + join stay reachable. Without that, a
// solo-workspace user had no path into either action.

export function WorkspaceSwitcher({
  open,
  onClose,
  currentWorkspaceId,
  currentUserId,
  workspaces,
}: {
  open: boolean;
  onClose: () => void;
  currentWorkspaceId: string;
  // Required so we can wipe the L3 read-model for this user when
  // switching. Without this, a brief stale-data window leaks the old
  // workspace's rows into the new workspace's pages until hydration
  // catches up.
  currentUserId: string;
  workspaces: WorkspaceMembership[];
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [pending, startTransition] = useTransition();
  const [newOpen, setNewOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);

  // Admin-anywhere gate. A pure member of every workspace they belong
  // to does not see the create button — they'd need to sign up again
  // with a fresh email to start their own workspace.
  const canCreateWorkspace = workspaces.some((w) => w.role === "admin");

  function onPick(workspaceId: string) {
    if (workspaceId === currentWorkspaceId) {
      onClose();
      return;
    }
    startTransition(async () => {
      const res = await switchWorkspaceAction({ workspaceId });
      if (res.ok) {
        // Wipe every client-side cache so the new workspace's pages
        // never briefly render the prior tenant's rows. The L3 local
        // store is included now (it wasn't before — see L3 Final
        // review). HydrationController will refill from the server on
        // the new scope.
        queryClient.clear();
        await Promise.all([
          flushPageCache(),
          clearLocalForUser(currentUserId),
        ]);
        router.replace("/");
        router.refresh();
      }
      onClose();
    });
  }

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Workspaces">
        <ul className="space-y-1">
          {workspaces.map((w) => (
            <li key={w.workspaceId}>
              <button
                type="button"
                onClick={() => onPick(w.workspaceId)}
                disabled={pending}
                className="flex w-full items-center justify-between rounded-lg px-3 py-3 text-left hover:bg-gray-50 disabled:opacity-60"
              >
                <span className="flex items-center gap-3">
                  <Avatar name={w.name} size="md" />
                  <span className="flex flex-col items-start">
                    <span className="text-sm font-medium text-gray-900">
                      {w.name}
                    </span>
                    <span className="text-xs text-gray-500">
                      {w.role === "admin" ? "Admin" : "Member"}
                    </span>
                  </span>
                </span>
                {w.workspaceId === currentWorkspaceId && (
                  <Check className="h-4 w-4 text-[#2E7D45]" aria-hidden />
                )}
              </button>
            </li>
          ))}
        </ul>

        <div className="mt-3 space-y-1 border-t border-gray-100 pt-3">
          {canCreateWorkspace ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                setNewOpen(true);
              }}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium text-gray-800 hover:bg-gray-50"
            >
              <Plus className="h-4 w-4 text-gray-500" aria-hidden />
              New workspace
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              onClose();
              setJoinOpen(true);
            }}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium text-gray-800 hover:bg-gray-50"
          >
            <KeyRound className="h-4 w-4 text-gray-500" aria-hidden />
            Join with code
          </button>
        </div>
      </Sheet>

      {canCreateWorkspace ? (
        <NewWorkspaceSheet
          open={newOpen}
          onClose={() => setNewOpen(false)}
          currentUserId={currentUserId}
        />
      ) : null}
      <JoinWorkspaceSheet open={joinOpen} onClose={() => setJoinOpen(false)} />
    </>
  );
}
