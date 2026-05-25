"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, X } from "lucide-react";

import {
  deleteMutation,
  listMutations,
  subscribeQueueChanges,
} from "@/lib/offline/queue";
import { drainQueue } from "@/lib/offline/drain";
import type { QueuedMutation } from "@/lib/offline/types";

// Surfaces any mutation that's stuck in "conflict" state. The drain loop
// halts the queue when a mutation reaches conflict so we don't apply
// later edits on top of a rejected earlier one — the user must dismiss
// the entry to unblock.
//
// Mounted globally under the OfflineIndicator. Scoped via props passed
// down from a server component that reads the active session, so this
// never shows another user's conflicts on a shared device.
export function ConflictBanner({
  userId,
  workspaceId,
}: {
  userId: string | null;
  workspaceId: string | null;
}) {
  const [rows, setRows] = useState<QueuedMutation[]>([]);

  useEffect(() => {
    if (!userId || !workspaceId) {
      setRows([]);
      return;
    }
    let cancelled = false;

    const refresh = async () => {
      if (cancelled) return;
      const next = await listMutations({
        userId,
        workspaceId,
        status: "conflict",
      });
      if (!cancelled) setRows(next);
    };

    void refresh();
    const unsubscribe = subscribeQueueChanges(() => void refresh());

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [userId, workspaceId]);

  if (!userId || !workspaceId || rows.length === 0) return null;

  async function dismiss(clientOpId: string) {
    await deleteMutation(clientOpId);
    // Removing the offender unblocks the queue — kick the drain so any
    // mutations queued behind it get a chance to run.
    if (userId && workspaceId) {
      void drainQueue({ userId, workspaceId });
    }
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed inset-x-0 top-9 z-[59] flex flex-col gap-1 px-3"
    >
      {rows.map((row) => (
        <div
          key={row.clientOpId}
          className="flex items-start gap-2 rounded-md bg-rose-600 px-3 py-2 text-xs text-white shadow-lg"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <div className="flex-1">
            <p className="font-semibold">{describeFailure(row)}</p>
            <p className="mt-0.5 text-white/80">
              {row.lastError ?? "The server rejected this change."}
            </p>
          </div>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => void dismiss(row.clientOpId)}
            className="-m-1 grid h-7 w-7 place-items-center rounded-full hover:bg-white/15"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

function describeFailure(row: QueuedMutation): string {
  switch (row.action) {
    case "updateTargetStatus":
      return "Couldn't change status";
    case "updateTarget":
      return "Couldn't save edit";
    case "assignTarget":
      return "Couldn't reassign";
    case "createTarget":
      return "Couldn't create target";
    case "deleteTarget":
      return "Couldn't delete target";
    case "createTask":
      return "Couldn't create task";
    case "updateTask":
      return "Couldn't save edit";
    case "updateTaskStatus":
      return "Couldn't change task status";
    case "assignTask":
      return "Couldn't reassign task";
    case "deleteTask":
      return "Couldn't delete task";
    case "createTeam":
      return "Couldn't create team";
    case "updateTeam":
      return "Couldn't rename team";
    case "archiveTeam":
      return "Couldn't archive team";
    case "addTeamMember":
      return "Couldn't add team member";
    case "removeTeamMember":
      return "Couldn't remove team member";
    case "updateTeamMemberRole":
      return "Couldn't change team role";
    case "markNotificationRead":
      return "Couldn't mark notification read";
  }
}
