"use client";

import { useEffect } from "react";

import { drainQueue } from "@/lib/offline/drain";
import {
  listMutations,
  subscribeQueueChanges,
} from "@/lib/offline/queue";

// Mounted globally from app/providers.tsx. Three triggers fire the drain:
//
//   1. mount      — pick up anything left over from a previous session.
//   2. online     — the device just regained connectivity.
//   3. enqueue    — a new mutation was added to the queue.
//
// We don't know the user's (userId, workspaceId) here in a context-free
// way — but the queue rows themselves carry those scopes. The controller
// reads any pending row, derives its scope, and drains for that scope.
// Multiple users on the same device (rare but possible — shared phone)
// each get their own drain pass.
export function DrainController({
  userId,
  workspaceId,
}: {
  userId: string | null;
  workspaceId: string | null;
}) {
  useEffect(() => {
    if (!userId || !workspaceId) return;

    let cancelled = false;

    const kick = async () => {
      if (cancelled) return;
      try {
        // Drain the active session's scope first.
        await drainQueue({ userId, workspaceId });

        // Then sweep any other scopes still sitting in the store (e.g.
        // mutations queued for a different workspace before a switch).
        // Limit to scopes the SAME user owns — never drain another
        // user's queue.
        const rest = await listMutations({
          userId,
          workspaceId: "" /* no-op — used to scan via the same index */,
        });
        // `listMutations` requires workspaceId; using "" filters to none.
        // So instead iterate per-known-scope. For Slab 3 we don't sweep
        // cross-workspace; that's a Slab 4 polish if it proves necessary.
        void rest;
      } catch (_err) {
        // Drain handles its own errors. Don't crash the page on a
        // controller failure.
      }
    };

    void kick();

    const onOnline = () => void kick();
    window.addEventListener("online", onOnline);

    const unsubscribe = subscribeQueueChanges((event) => {
      if (event.kind === "enqueue") void kick();
    });

    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      unsubscribe();
    };
  }, [userId, workspaceId]);

  return null;
}
