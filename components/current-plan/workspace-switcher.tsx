"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";

import { Sheet } from "@/components/ui/sheet";
import { Avatar } from "@/components/ui/avatar";
import { switchWorkspaceAction } from "@/app/_actions/workspaces";
import { flushPageCache } from "@/lib/pwa/offline";
import { clearLocalForUser } from "@/lib/local/store";

export type WorkspaceMembership = {
  workspaceId: string;
  name: string;
  role: "admin" | "member";
};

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
    <Sheet open={open} onClose={onClose} title="Switch workspace">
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
    </Sheet>
  );
}
