"use client";

import { useEffect, useState } from "react";

import {
  getLocalTarget,
  listLocalActivityForTarget,
  listLocalNotifications,
  listLocalPlans,
  listLocalTargetsForPlan,
  listLocalTargetsForWorkspace,
  putLocalNotification,
  subscribeLocalStore,
  type LocalStoreEvent,
} from "./store";
import { todayUtc } from "@/lib/date";
import type {
  LocalActivity,
  LocalNotification,
  LocalPlan,
  LocalTarget,
} from "./types";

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

// Notifications for the current (user, workspace), newest first.
export function useLocalNotificationsForScope(
  userId: string,
  workspaceId: string,
  initial: LocalNotification[],
): LocalNotification[] {
  const [rows, setRows] = useState<LocalNotification[]>(initial);

  useEffect(() => {
    let cancelled = false;

    const refresh = async () => {
      const next = await listLocalNotifications({ userId, workspaceId });
      if (!cancelled) setRows(next);
    };

    void refresh();

    const unsubscribe = subscribeLocalStore((event) => {
      if (
        event.kind === "notification" ||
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
  }, [userId, workspaceId]);

  return rows;
}

// Mark a local notification row as read by writing readAt = now. The
// hook subscribers re-render. The server-action call is the caller's
// responsibility (Slab 7 keeps mark-read online-only — the local
// write is purely optimistic).
export async function markLocalNotificationReadById(
  row: LocalNotification,
): Promise<void> {
  if (row.readAt) return;
  await putLocalNotification({ ...row, readAt: new Date().toISOString() });
}

export async function markLocalNotificationsAllReadFor(
  userId: string,
  workspaceId: string,
): Promise<void> {
  const rows = await listLocalNotifications({ userId, workspaceId });
  const now = new Date().toISOString();
  await Promise.all(
    rows
      .filter((r) => !r.readAt)
      .map((r) => putLocalNotification({ ...r, readAt: now })),
  );
}

function matchesTarget(event: LocalStoreEvent, id: string): boolean {
  if (event.kind === "bulk") return true;
  if (event.kind === "clear") return true;
  if (event.kind === "target" && (event.id === id || event.id === undefined)) {
    return true;
  }
  return false;
}

// Plans grouped current/upcoming/past with per-plan totalTargets +
// doneTargets counts derived from the local targets store. Drives the
// /plans page. Re-derives on any plan or target change in the store.
export type LocalPlanWithCounts = LocalPlan & {
  totalTargets: number;
  doneTargets: number;
};
export type GroupedLocalPlans = {
  current: LocalPlanWithCounts | null;
  upcoming: LocalPlanWithCounts[];
  past: LocalPlanWithCounts[];
};

export function useLocalPlansWithCounts(
  workspaceId: string,
  initial: GroupedLocalPlans,
): GroupedLocalPlans {
  const [grouped, setGrouped] = useState<GroupedLocalPlans>(initial);

  useEffect(() => {
    let cancelled = false;

    const refresh = async () => {
      const [plans, targets] = await Promise.all([
        listLocalPlans(workspaceId),
        listLocalTargetsForWorkspace(workspaceId),
      ]);
      if (cancelled) return;

      // Count totalTargets and doneTargets per plan in a single pass.
      const counts = new Map<string, { total: number; done: number }>();
      for (const t of targets) {
        const c = counts.get(t.planId) ?? { total: 0, done: 0 };
        c.total += 1;
        if (t.status === "done") c.done += 1;
        counts.set(t.planId, c);
      }

      const today = todayUtc();
      const todayMs = today.getTime();
      const decorated: LocalPlanWithCounts[] = plans.map((p) => ({
        ...p,
        totalTargets: counts.get(p.id)?.total ?? 0,
        doneTargets: counts.get(p.id)?.done ?? 0,
      }));

      const current =
        decorated.find(
          (p) =>
            !p.archivedAt &&
            new Date(p.startsOn).getTime() <= todayMs &&
            new Date(p.endsOn).getTime() >= todayMs,
        ) ?? null;
      const upcoming = decorated
        .filter(
          (p) => !p.archivedAt && new Date(p.startsOn).getTime() > todayMs,
        )
        .sort(
          (a, b) =>
            new Date(a.startsOn).getTime() - new Date(b.startsOn).getTime(),
        );
      const past = decorated
        .filter(
          (p) =>
            !!p.archivedAt ||
            (!p.archivedAt && new Date(p.endsOn).getTime() < todayMs),
        )
        .filter((p) => p.id !== current?.id)
        .sort(
          (a, b) =>
            new Date(b.endsOn).getTime() - new Date(a.endsOn).getTime(),
        );

      setGrouped({ current, upcoming, past });
    };

    void refresh();

    const unsubscribe = subscribeLocalStore((event) => {
      if (
        event.kind === "plan" ||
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
  }, [workspaceId]);

  return grouped;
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
