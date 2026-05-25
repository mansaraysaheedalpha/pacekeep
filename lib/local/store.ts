"use client";

// Local-first data store. Lives in the same IndexedDB database
// (`pacekeep`) as the L2 mutation queue — the connection + schema
// evolution rules are defined in ./db.ts. This file is purely the
// typed accessors over the v2 read-model stores.
//
// Why store the *client* shapes (LocalTarget, LocalPlan, ...) rather
// than the raw Prisma rows: the UI already consumes the client shapes.
// Storing them as-written means read paths can hand IndexedDB rows to
// React with zero translation. Write paths (server pull + L2
// dispatcher's optimistic update, in Slab 2) are responsible for the
// translation from Prisma → Local types.

import {
  isIdbUnavailable,
  LOCAL_STORES as STORES,
  openPacekeepDb,
  wrapIdbRequest,
} from "./db";
import type {
  LocalActivity,
  LocalMember,
  LocalNotification,
  LocalPlan,
  LocalPreferences,
  LocalSyncCursor,
  LocalTarget,
  LocalTask,
  LocalUser,
  LocalWorkspace,
} from "./types";

// Index names — keep in sync with lib/local/db.ts onupgradeneeded.
const IDX = {
  membersByUser: "by_user",
  membersByWorkspace: "by_workspace",
  plansByWorkspace: "by_workspace",
  targetsByPlan: "by_plan",
  targetsByWorkspace: "by_workspace",
  targetsByTeam: "by_team",
  tasksByTarget: "by_target",
  tasksByWorkspace: "by_workspace",
  activityByTarget: "by_target_createdAt",
  notificationsByUserCreated: "by_user_workspace_createdAt",
} as const;

const isUnavailable = isIdbUnavailable;
const wrap = wrapIdbRequest;

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => T | Promise<T>,
): Promise<T> {
  const db = await openPacekeepDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result: T;
    Promise.resolve(fn(store))
      .then((r) => {
        result = r;
      })
      .catch(reject);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("tx aborted"));
  });
}

async function cursorAll<T>(
  storeName: string,
  index: string | null,
  range: IDBKeyRange | null,
  direction: IDBCursorDirection = "next",
): Promise<T[]> {
  return withStore(storeName, "readonly", (store) => {
    return new Promise<T[]>((resolve, reject) => {
      const out: T[] = [];
      const source = index ? store.index(index) : store;
      const req = source.openCursor(range, direction);
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          out.push(cursor.value as T);
          cursor.continue();
        } else {
          resolve(out);
        }
      };
      req.onerror = () => reject(req.error);
    });
  });
}

// --- BroadcastChannel reactivity --------------------------------------

// Same pattern as lib/offline/queue.ts — components can subscribe to
// store changes and re-read affected slices. Cheap and cross-tab.
const CHANNEL_NAME = "pacekeep:local-store";
let channel: BroadcastChannel | null = null;
function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined") return null;
  if (typeof BroadcastChannel === "undefined") return null;
  if (!channel) channel = new BroadcastChannel(CHANNEL_NAME);
  return channel;
}

export type LocalStoreEvent = {
  kind:
    | "target"
    | "task"
    | "plan"
    | "workspace"
    | "member"
    | "activity"
    | "notification"
    | "preferences"
    | "user"
    | "bulk"
    | "clear";
  id?: string;
  workspaceId?: string;
  userId?: string;
};

function emit(event: LocalStoreEvent): void {
  const c = getChannel();
  if (c) c.postMessage(event);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<LocalStoreEvent>("pacekeep:local-store-change", {
        detail: event,
      }),
    );
  }
}

export function subscribeLocalStore(
  handler: (e: LocalStoreEvent) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const onLocal = (ev: Event) => {
    const ce = ev as CustomEvent<LocalStoreEvent>;
    if (ce.detail) handler(ce.detail);
  };
  window.addEventListener("pacekeep:local-store-change", onLocal);
  const c = getChannel();
  const onRemote = (msg: MessageEvent<LocalStoreEvent>) => {
    if (msg.data) handler(msg.data);
  };
  c?.addEventListener("message", onRemote);
  return () => {
    window.removeEventListener("pacekeep:local-store-change", onLocal);
    c?.removeEventListener("message", onRemote);
  };
}

// --- User -------------------------------------------------------------

export async function putLocalUser(user: LocalUser): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.user, "readwrite", (store) => wrap(store.put(user)));
  emit({ kind: "user", id: user.id });
}

export async function getLocalUser(id: string): Promise<LocalUser | null> {
  if (isUnavailable()) return null;
  return (await withStore(STORES.user, "readonly", (store) =>
    wrap(store.get(id)),
  )) as LocalUser | null;
}

// --- Workspaces -------------------------------------------------------

export async function putLocalWorkspace(ws: LocalWorkspace): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.workspaces, "readwrite", (store) =>
    wrap(store.put(ws)),
  );
  emit({ kind: "workspace", id: ws.id });
}

export async function getLocalWorkspace(
  id: string,
): Promise<LocalWorkspace | null> {
  if (isUnavailable()) return null;
  return (await withStore(STORES.workspaces, "readonly", (store) =>
    wrap(store.get(id)),
  )) as LocalWorkspace | null;
}

// --- Members ----------------------------------------------------------

export async function putLocalMember(m: LocalMember): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.members, "readwrite", (store) => wrap(store.put(m)));
  emit({ kind: "member", workspaceId: m.workspaceId, userId: m.userId });
}

export async function deleteLocalMember(
  workspaceId: string,
  userId: string,
): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.members, "readwrite", (store) =>
    wrap(store.delete([workspaceId, userId])),
  );
  emit({ kind: "member", workspaceId, userId });
}

export async function listLocalMembers(
  workspaceId: string,
): Promise<LocalMember[]> {
  if (isUnavailable()) return [];
  return cursorAll<LocalMember>(
    STORES.members,
    IDX.membersByWorkspace,
    IDBKeyRange.only(workspaceId),
  );
}

export async function listLocalWorkspacesForUser(
  userId: string,
): Promise<LocalWorkspace[]> {
  if (isUnavailable()) return [];
  const memberships = await cursorAll<LocalMember>(
    STORES.members,
    IDX.membersByUser,
    IDBKeyRange.only(userId),
  );
  const wsIds = memberships.map((m) => m.workspaceId);
  if (wsIds.length === 0) return [];
  return withStore(STORES.workspaces, "readonly", async (store) => {
    const results = await Promise.all(
      wsIds.map((id) => wrap<LocalWorkspace | undefined>(store.get(id))),
    );
    return results.filter((w): w is LocalWorkspace => Boolean(w));
  });
}

// --- Plans ------------------------------------------------------------

export async function putLocalPlan(p: LocalPlan): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.plans, "readwrite", (store) => wrap(store.put(p)));
  emit({ kind: "plan", id: p.id, workspaceId: p.workspaceId });
}

export async function deleteLocalPlan(id: string): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.plans, "readwrite", (store) =>
    wrap(store.delete(id)),
  );
  emit({ kind: "plan", id });
}

export async function getLocalPlan(id: string): Promise<LocalPlan | null> {
  if (isUnavailable()) return null;
  return (await withStore(STORES.plans, "readonly", (store) =>
    wrap(store.get(id)),
  )) as LocalPlan | null;
}

export async function listLocalPlans(
  workspaceId: string,
): Promise<LocalPlan[]> {
  if (isUnavailable()) return [];
  return cursorAll<LocalPlan>(
    STORES.plans,
    IDX.plansByWorkspace,
    IDBKeyRange.only(workspaceId),
  );
}

// --- Targets ----------------------------------------------------------

export async function putLocalTarget(t: LocalTarget): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.targets, "readwrite", (store) => wrap(store.put(t)));
  emit({ kind: "target", id: t.id, workspaceId: t.workspaceId });
}

export async function deleteLocalTarget(id: string): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.targets, "readwrite", (store) =>
    wrap(store.delete(id)),
  );
  emit({ kind: "target", id });
}

export async function getLocalTarget(id: string): Promise<LocalTarget | null> {
  if (isUnavailable()) return null;
  return (await withStore(STORES.targets, "readonly", (store) =>
    wrap(store.get(id)),
  )) as LocalTarget | null;
}

export async function listLocalTargetsForPlan(
  planId: string,
): Promise<LocalTarget[]> {
  if (isUnavailable()) return [];
  return cursorAll<LocalTarget>(
    STORES.targets,
    IDX.targetsByPlan,
    IDBKeyRange.only(planId),
  );
}

export async function listLocalTargetsForWorkspace(
  workspaceId: string,
): Promise<LocalTarget[]> {
  if (isUnavailable()) return [];
  return cursorAll<LocalTarget>(
    STORES.targets,
    IDX.targetsByWorkspace,
    IDBKeyRange.only(workspaceId),
  );
}

export async function listLocalTargetsForTeam(
  teamId: string,
): Promise<LocalTarget[]> {
  if (isUnavailable()) return [];
  return cursorAll<LocalTarget>(
    STORES.targets,
    IDX.targetsByTeam,
    IDBKeyRange.only(teamId),
  );
}

// Delete a temp target row + insert the server-confirmed row in ONE
// IndexedDB transaction with a single change event. Without this,
// createTarget's "delete temp, put real" sequence briefly orphaned the
// row between two events; list views could blink.
export async function swapLocalTargetAtomically(
  tempId: string,
  next: LocalTarget,
): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.targets, "readwrite", async (store) => {
    if (tempId !== next.id) {
      await wrapIdbRequest(store.delete(tempId));
    }
    await wrapIdbRequest(store.put(next));
  });
  // Single event for the whole swap.
  emit({ kind: "target", id: next.id, workspaceId: next.workspaceId });
}

// --- Tasks ------------------------------------------------------------

export async function putLocalTask(t: LocalTask): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.tasks, "readwrite", (store) => wrap(store.put(t)));
  emit({ kind: "task", id: t.id, workspaceId: t.workspaceId });
}

export async function deleteLocalTask(id: string): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.tasks, "readwrite", (store) =>
    wrap(store.delete(id)),
  );
  emit({ kind: "task", id });
}

export async function getLocalTask(id: string): Promise<LocalTask | null> {
  if (isUnavailable()) return null;
  return (await withStore(STORES.tasks, "readonly", (store) =>
    wrap(store.get(id)),
  )) as LocalTask | null;
}

export async function listLocalTasksForTarget(
  targetId: string,
): Promise<LocalTask[]> {
  if (isUnavailable()) return [];
  return cursorAll<LocalTask>(
    STORES.tasks,
    IDX.tasksByTarget,
    IDBKeyRange.only(targetId),
  );
}

export async function listLocalTasksForWorkspace(
  workspaceId: string,
): Promise<LocalTask[]> {
  if (isUnavailable()) return [];
  return cursorAll<LocalTask>(
    STORES.tasks,
    IDX.tasksByWorkspace,
    IDBKeyRange.only(workspaceId),
  );
}

// Same atomic-swap pattern as swapLocalTargetAtomically — used by the
// L2 dispatcher's apply path when a createTask mutation resolves with
// a real server-side id, replacing the predicted clientOpId-keyed row.
export async function swapLocalTaskAtomically(
  tempId: string,
  next: LocalTask,
): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.tasks, "readwrite", async (store) => {
    if (tempId !== next.id) {
      await wrapIdbRequest(store.delete(tempId));
    }
    await wrapIdbRequest(store.put(next));
  });
  emit({ kind: "task", id: next.id, workspaceId: next.workspaceId });
}

// --- Activity ---------------------------------------------------------

export async function putLocalActivity(a: LocalActivity): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.activity, "readwrite", (store) => wrap(store.put(a)));
  emit({ kind: "activity", id: a.id });
}

export async function deleteLocalActivity(id: string): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.activity, "readwrite", (store) =>
    wrap(store.delete(id)),
  );
  emit({ kind: "activity", id });
}

export async function listLocalActivityForTarget(
  targetId: string,
): Promise<LocalActivity[]> {
  if (isUnavailable()) return [];
  // Newest first — `prev` cursor on the compound (targetId, createdAt).
  return cursorAll<LocalActivity>(
    STORES.activity,
    IDX.activityByTarget,
    IDBKeyRange.bound([targetId, ""], [targetId, "￿"]),
    "prev",
  );
}

// --- Notifications ----------------------------------------------------

export async function putLocalNotification(
  n: LocalNotification,
): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.notifications, "readwrite", (store) =>
    wrap(store.put(n)),
  );
  emit({ kind: "notification", id: n.id, userId: n.userId });
}

export async function getLocalNotification(
  id: string,
): Promise<LocalNotification | null> {
  if (isUnavailable()) return null;
  return (await withStore(STORES.notifications, "readonly", (store) =>
    wrap(store.get(id)),
  )) as LocalNotification | null;
}

export async function listLocalNotifications(params: {
  userId: string;
  workspaceId: string;
}): Promise<LocalNotification[]> {
  if (isUnavailable()) return [];
  // Newest first.
  return cursorAll<LocalNotification>(
    STORES.notifications,
    IDX.notificationsByUserCreated,
    IDBKeyRange.bound(
      [params.userId, params.workspaceId, ""],
      [params.userId, params.workspaceId, "￿"],
    ),
    "prev",
  );
}

// --- Preferences ------------------------------------------------------

export async function putLocalPreferences(
  p: LocalPreferences,
): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.preferences, "readwrite", (store) =>
    wrap(store.put(p)),
  );
  emit({ kind: "preferences", userId: p.userId });
}

export async function getLocalPreferences(
  userId: string,
): Promise<LocalPreferences | null> {
  if (isUnavailable()) return null;
  return (await withStore(STORES.preferences, "readonly", (store) =>
    wrap(store.get(userId)),
  )) as LocalPreferences | null;
}

// --- Sync cursors -----------------------------------------------------

export async function getLocalSyncCursor(
  userId: string,
  workspaceId: string,
): Promise<LocalSyncCursor | null> {
  if (isUnavailable()) return null;
  return (await withStore(STORES.syncCursors, "readonly", (store) =>
    wrap(store.get([userId, workspaceId])),
  )) as LocalSyncCursor | null;
}

export async function putLocalSyncCursor(
  cursor: LocalSyncCursor,
): Promise<void> {
  if (isUnavailable()) return;
  await withStore(STORES.syncCursors, "readwrite", (store) =>
    wrap(store.put(cursor)),
  );
}

// --- Wipe ------------------------------------------------------------

// Clear everything for a user. Called on sign-out (mirrors the queue's
// clearMutationsFor). The L2 `mutations` store is NOT touched here —
// that has its own clear helper.
export async function clearLocalForUser(userId: string): Promise<void> {
  if (isUnavailable()) return;
  const db = await openPacekeepDb();
  const storesToClear = [
    STORES.user,
    STORES.workspaces,
    STORES.members,
    STORES.plans,
    STORES.targets,
    STORES.activity,
    STORES.notifications,
    STORES.preferences,
    STORES.syncCursors,
  ];
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storesToClear, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("tx aborted"));
    // Naively wipe all rows. We don't index every store by userId, and
    // sign-out is rare enough that a full clear is the safe play.
    for (const name of storesToClear) {
      tx.objectStore(name).clear();
    }
  });
  emit({ kind: "clear", userId });
}
