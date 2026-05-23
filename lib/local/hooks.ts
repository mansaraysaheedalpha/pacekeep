"use client";

import { useEffect, useState } from "react";

import {
  getLocalTarget,
  listLocalActivityForTarget,
  listLocalTargetsForPlan,
  subscribeLocalStore,
  type LocalStoreEvent,
} from "./store";
import type { LocalActivity, LocalTarget } from "./types";

// React hooks that subscribe to the L3 local read-model store.
//
// Each hook follows the same pattern: seed from server-rendered
// initial data, then re-read from IndexedDB on mount and on every
// store-change event. The local row wins after the first re-read —
// it carries any optimistic mutations the L2 dispatcher has already
// applied locally. If IndexedDB is unavailable (SSR, no IDB), the
// hook just returns the initial prop.
//
// Why subscribe-then-re-read instead of caching in a context: store
// events fire from multiple places (drain, hydration, other tabs).
// A single subscription per consumer keeps the data flow obvious
// and matches React's pull model. The cost is a re-read on every
// event; for our row sizes this is microseconds.

export function useLocalTarget(
  id: string,
  initial: LocalTarget,
): LocalTarget {
  const [row, setRow] = useState<LocalTarget>(initial);

  useEffect(() => {
    let cancelled = false;

    const refresh = async () => {
      const next = await getLocalTarget(id);
      if (!cancelled && next) setRow(next);
    };

    void refresh();

    const unsubscribe = subscribeLocalStore((event) => {
      if (matchesTarget(event, id)) void refresh();
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [id]);

  return row;
}

export function useLocalActivityForTarget(
  targetId: string,
  initial: LocalActivity[],
): LocalActivity[] {
  const [rows, setRows] = useState<LocalActivity[]>(initial);

  useEffect(() => {
    let cancelled = false;

    const refresh = async () => {
      const next = await listLocalActivityForTarget(targetId);
      if (!cancelled) setRows(next);
    };

    void refresh();

    const unsubscribe = subscribeLocalStore((event) => {
      // Activity rows can change via bulk hydration; target rows can
      // change via mutations (which may indirectly imply new activity
      // is on the way). Refresh on either.
      if (event.kind === "activity" || event.kind === "bulk") void refresh();
      if (matchesTarget(event, targetId)) void refresh();
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [targetId]);

  return rows;
}

function matchesTarget(event: LocalStoreEvent, id: string): boolean {
  if (event.kind === "bulk") return true;
  if (event.kind === "clear") return true;
  if (event.kind === "target" && (event.id === id || event.id === undefined)) {
    return true;
  }
  return false;
}

// Targets for a plan, ordered by createdAt ASC to match the server's
// canonical order. The createdTargets-via-clientOpId from the dispatcher
// have current timestamps so they sort to the end naturally.
export function useLocalTargetsForPlan(
  planId: string,
  initial: LocalTarget[],
): LocalTarget[] {
  const [rows, setRows] = useState<LocalTarget[]>(initial);

  useEffect(() => {
    let cancelled = false;

    const refresh = async () => {
      const next = await listLocalTargetsForPlan(planId);
      if (cancelled) return;
      next.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      setRows(next);
    };

    void refresh();

    const unsubscribe = subscribeLocalStore((event) => {
      // Any target change might affect this list (status / owner /
      // due-date filter chips re-bucket). Bulk and clear always fire.
      if (
        event.kind === "target" ||
        event.kind === "bulk" ||
        event.kind === "clear"
      ) {
        void refresh();
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [planId]);

  return rows;
}
