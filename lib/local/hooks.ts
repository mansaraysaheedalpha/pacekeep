"use client";

import { useEffect, useState } from "react";

import {
  getLocalTarget,
  getLocalTask,
  getLocalWorkspace,
  listLocalActivityForTarget,
  listLocalMembers,
  listLocalNotifications,
  listLocalPlans,
  listLocalTargetsForPlan,
  listLocalTargetsForTeam,
  listLocalTargetsForWorkspace,
  listLocalTasksForTarget,
  listLocalTasksForWorkspace,
  putLocalNotification,
  subscribeLocalStore,
  type LocalStoreEvent,
} from "./store";
import { openPacekeepDb, LOCAL_STORES } from "./db";
import { todayUtc } from "@/lib/date";
import type {
  LocalActivity,
  LocalMember,
  LocalNotification,
  LocalPlan,
  LocalTarget,
  LocalTask,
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
// First-load race guard: on the very first refresh after mount, if
// the local store is empty but the seed contained data, we KEEP the
// seed instead of overwriting it with []. Otherwise a fresh
// workspace switch flashes empty during the moment between mount
// and the bulk hydration completing. The "bulk" / "clear" event
// from hydration fires a non-initial refresh which then writes
// whatever the local store says — including empty if the workspace
// is genuinely empty.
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

// Workspace members for /settings. Returns LocalMember rows ordered
// admins-first then by joinedAt ASC to match the server's listMembers
// shape.
export function useLocalMembersForWorkspace(
  workspaceId: string,
  initial: LocalMember[],
): LocalMember[] {
  const [rows, setRows] = useState<LocalMember[]>(initial);

  useEffect(() => {
    let cancelled = false;
    let isFirstRefresh = true;
    const initialHadData = initial.length > 0;

    const refresh = async () => {
      const next = await listLocalMembers(workspaceId);
      if (cancelled) return;
      if (isFirstRefresh && next.length === 0 && initialHadData) {
        isFirstRefresh = false;
        return;
      }
      isFirstRefresh = false;
      next.sort((a, b) => {
        if (a.role !== b.role) return a.role === "admin" ? -1 : 1;
        return a.joinedAt.localeCompare(b.joinedAt);
      });
      setRows(next);
    };

    void refresh();
    const unsubscribe = subscribeLocalStore((event) => {
      if (
        event.kind === "member" ||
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
  }, [workspaceId, initial]);

  return rows;
}

// Joined "this user's workspace memberships" — one row per workspace
// the user belongs to, with the workspace's name + the user's role.
// Powers the Profile screen's Workspaces section.
export type LocalProfileMembership = {
  workspaceId: string;
  name: string;
  role: "admin" | "member";
};

export function useLocalMembershipsForUser(
  userId: string,
  initial: LocalProfileMembership[],
): LocalProfileMembership[] {
  const [rows, setRows] = useState<LocalProfileMembership[]>(initial);

  useEffect(() => {
    let cancelled = false;
    let isFirstRefresh = true;
    const initialHadData = initial.length > 0;

    const refresh = async () => {
      // Walk the member store by_user index, then look up each
      // workspace's name. Cheap join over the few workspaces a user
      // belongs to (~1-5 in practice).
      const db = await openPacekeepDb();
      const memberships = await new Promise<LocalMember[]>((resolve, reject) => {
        const tx = db.transaction(LOCAL_STORES.members, "readonly");
        const idx = tx.objectStore(LOCAL_STORES.members).index("by_user");
        const req = idx.openCursor(IDBKeyRange.only(userId));
        const out: LocalMember[] = [];
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            out.push(cursor.value as LocalMember);
            cursor.continue();
          } else {
            resolve(out);
          }
        };
        req.onerror = () => reject(req.error);
      });
      const joined: LocalProfileMembership[] = [];
      for (const m of memberships) {
        const w = await getLocalWorkspace(m.workspaceId);
        if (w) joined.push({ workspaceId: w.id, name: w.name, role: m.role });
      }
      if (cancelled) return;
      if (isFirstRefresh && joined.length === 0 && initialHadData) {
        isFirstRefresh = false;
        return;
      }
      isFirstRefresh = false;
      setRows(joined);
    };

    void refresh();
    const unsubscribe = subscribeLocalStore((event) => {
      if (
        event.kind === "member" ||
        event.kind === "workspace" ||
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
  }, [userId, initial]);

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
    let isFirstRefresh = true;
    const initialHadData = initial.length > 0;

    const refresh = async () => {
      const next = await listLocalNotifications({ userId, workspaceId });
      if (cancelled) return;
      if (isFirstRefresh && next.length === 0 && initialHadData) {
        isFirstRefresh = false;
        return;
      }
      isFirstRefresh = false;
      setRows(next);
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
  }, [userId, workspaceId, initial]);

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
    let isFirstRefresh = true;
    const initialHadData =
      !!initial.current || initial.upcoming.length > 0 || initial.past.length > 0;

    const refresh = async () => {
      const [plans, targets] = await Promise.all([
        listLocalPlans(workspaceId),
        listLocalTargetsForWorkspace(workspaceId),
      ]);
      if (cancelled) return;

      // Count totalTargets and doneTargets per plan in a single pass.
      // v2 targets have no plan — skip them; their counts surface via
      // their owning team, not their (absent) plan.
      const counts = new Map<string, { total: number; done: number }>();
      for (const t of targets) {
        if (t.planId === null) continue;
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

      const localHasData = !!current || upcoming.length > 0 || past.length > 0;
      if (isFirstRefresh && !localHasData && initialHadData) {
        isFirstRefresh = false;
        return;
      }
      isFirstRefresh = false;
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
  }, [workspaceId, initial]);

  return grouped;
}

// Targets for a team, ordered by updatedAt DESC to match the
// team-detail "recent targets" list contract. A predicted-apply
// from createTarget lands with `updatedAt = now` and sorts to the
// top naturally.
export function useLocalTargetsForTeam(
  teamId: string,
  initial: LocalTarget[],
): LocalTarget[] {
  const [rows, setRows] = useState<LocalTarget[]>(initial);

  useEffect(() => {
    let cancelled = false;
    let isFirstRefresh = true;
    const initialHadData = initial.length > 0;

    const refresh = async () => {
      const next = await listLocalTargetsForTeam(teamId);
      if (cancelled) return;
      if (isFirstRefresh && next.length === 0 && initialHadData) {
        isFirstRefresh = false;
        return;
      }
      isFirstRefresh = false;
      next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      setRows(next);
    };

    void refresh();

    const unsubscribe = subscribeLocalStore((event) => {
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
  }, [teamId, initial]);

  return rows;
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
    let isFirstRefresh = true;
    const initialHadData = initial.length > 0;

    const refresh = async () => {
      const next = await listLocalTargetsForPlan(planId);
      if (cancelled) return;
      if (isFirstRefresh && next.length === 0 && initialHadData) {
        isFirstRefresh = false;
        return;
      }
      isFirstRefresh = false;
      next.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      setRows(next);
    };

    void refresh();

    const unsubscribe = subscribeLocalStore((event) => {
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
  }, [planId, initial]);

  return rows;
}

// --- Tasks ------------------------------------------------------------

// Single-task subscription. Mirrors useLocalTarget — seeds from a
// server-rendered row, then re-reads from IndexedDB on mount and on
// every task store-change.
export function useLocalTask(id: string, initial: LocalTask): LocalTask {
  const [row, setRow] = useState<LocalTask>(initial);

  useEffect(() => {
    let cancelled = false;

    const refresh = async () => {
      const next = await getLocalTask(id);
      if (!cancelled && next) setRow(next);
    };

    void refresh();

    const unsubscribe = subscribeLocalStore((event) => {
      if (matchesTask(event, id)) void refresh();
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [id]);

  return row;
}

// Tasks under a target, ordered by createdAt ASC to match the server's
// canonical order. Same first-load race guard as useLocalTargetsForPlan:
// if the local store is empty on first refresh but the seed had data,
// keep the seed rather than flash empty.
export function useLocalTasksForTarget(
  targetId: string,
  initial: LocalTask[],
): LocalTask[] {
  const [rows, setRows] = useState<LocalTask[]>(initial);

  useEffect(() => {
    let cancelled = false;
    let isFirstRefresh = true;
    const initialHadData = initial.length > 0;

    const refresh = async () => {
      const next = await listLocalTasksForTarget(targetId);
      if (cancelled) return;
      if (isFirstRefresh && next.length === 0 && initialHadData) {
        isFirstRefresh = false;
        return;
      }
      isFirstRefresh = false;
      next.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      setRows(next);
    };

    void refresh();

    const unsubscribe = subscribeLocalStore((event) => {
      if (
        event.kind === "task" ||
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
  }, [targetId, initial]);

  return rows;
}

// Cross-target task list for the "My tasks" home view. Filters
// workspace-wide tasks down to the current user's assignments at
// read time — workspace-task counts are small enough that the extra
// filter is cheaper than maintaining a compound index.
export function useLocalTasksForUser(
  workspaceId: string,
  userId: string,
  initial: LocalTask[],
): LocalTask[] {
  const [rows, setRows] = useState<LocalTask[]>(initial);

  useEffect(() => {
    let cancelled = false;
    let isFirstRefresh = true;
    const initialHadData = initial.length > 0;

    const refresh = async () => {
      const next = await listLocalTasksForWorkspace(workspaceId);
      if (cancelled) return;
      if (isFirstRefresh && next.length === 0 && initialHadData) {
        isFirstRefresh = false;
        return;
      }
      isFirstRefresh = false;
      const mine = next.filter((t) =>
        t.assignees.some((a) => a.userId === userId),
      );
      setRows(mine);
    };

    void refresh();

    const unsubscribe = subscribeLocalStore((event) => {
      if (
        event.kind === "task" ||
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
  }, [workspaceId, userId, initial]);

  return rows;
}

function matchesTask(event: LocalStoreEvent, id: string): boolean {
  if (event.kind === "bulk") return true;
  if (event.kind === "clear") return true;
  if (event.kind === "task" && (event.id === id || event.id === undefined)) {
    return true;
  }
  return false;
}

// Map of targetId → target title for every target in the workspace.
// Used by the "My tasks" home view to render `in <target title>` under
// each task row without forcing every consumer to subscribe to the
// targets store independently.
export function useLocalTargetTitlesForWorkspace(
  workspaceId: string,
  initial: Record<string, string>,
): Record<string, string> {
  const [titles, setTitles] =
    useState<Record<string, string>>(initial);

  useEffect(() => {
    let cancelled = false;
    let isFirstRefresh = true;
    const initialHadData = Object.keys(initial).length > 0;

    const refresh = async () => {
      const rows = await listLocalTargetsForWorkspace(workspaceId);
      if (cancelled) return;
      if (isFirstRefresh && rows.length === 0 && initialHadData) {
        isFirstRefresh = false;
        return;
      }
      isFirstRefresh = false;
      const next: Record<string, string> = {};
      for (const r of rows) next[r.id] = r.title;
      setTitles(next);
    };

    void refresh();

    const unsubscribe = subscribeLocalStore((event) => {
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
  }, [workspaceId, initial]);

  return titles;
}
