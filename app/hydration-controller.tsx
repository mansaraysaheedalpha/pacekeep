"use client";

import { useEffect } from "react";

import { hydrateFromServer } from "@/lib/local/hydrate";

// Fires hydrateFromServer when the active session scope changes
// (sign-in, sign-out, workspace switch). The (userId, workspaceId)
// pair is passed in by the server wrapper that already runs in the
// root layout for the DrainController. Mounting these side by side
// keeps the layout simple and ensures both controllers see the same
// session.
//
// Hydration is also re-triggered on the `online` event so a user who
// signed in offline (or whose session expired during a no-network
// stretch) refills the local store the moment they reconnect.
export function HydrationController({
  userId,
  workspaceId,
}: {
  userId: string | null;
  workspaceId: string | null;
}) {
  useEffect(() => {
    if (!userId || !workspaceId) return;

    let cancelled = false;
    const run = async () => {
      if (cancelled) return;
      await hydrateFromServer({ userId, workspaceId });
    };

    void run();

    const onOnline = () => void run();
    window.addEventListener("online", onOnline);

    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
    };
  }, [userId, workspaceId]);

  return null;
}
