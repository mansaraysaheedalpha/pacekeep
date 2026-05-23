"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { drainQueue } from "@/lib/offline/drain";
import {
  getMutation,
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
  const router = useRouter();

  useEffect(() => {
    if (!userId || !workspaceId) return;

    let cancelled = false;

    const kick = async () => {
      if (cancelled) return;
      try {
        await drainQueue({ userId, workspaceId });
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
      // When a mutation transitions to "applied", refresh server
      // components so optimistic UI (e.g. a createTarget temp card
      // with a clientOpId-as-id) reconciles to the server-confirmed
      // row.
      if (event.kind === "status" && event.clientOpId) {
        void getMutation(event.clientOpId).then((row) => {
          if (row?.status === "applied") router.refresh();
        });
      }
    });

    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      unsubscribe();
    };
  }, [userId, workspaceId, router]);

  return null;
}
