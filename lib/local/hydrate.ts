"use client";

// Pull the current user's workspace data from the server and write
// every row into the L3 local read-model store. Called on sign-in,
// workspace switch, and reconnect via HydrationController.
//
// Two modes:
//
//   FULL  — sent when there's no sync cursor yet. Server returns the
//           entire workspace payload; client clear-and-puts each
//           scoped store. This is the first pull after sign-in /
//           workspace switch / sign-up.
//
//   DELTA — sent when a cursor exists. Server returns only rows that
//           changed since the cursor, plus tombstones for hard-
//           deleted rows. Client merges (put, don't clear) for the
//           delta entities, applies tombstones as local deletes, and
//           still clear-and-puts the bounded entities (members,
//           notifications, preferences) since they don't have a
//           clean updatedAt to delta against.
//
// The cursor advances to the server's `serverTime` after every
// successful pull regardless of mode.

import { TombstoneEntityType } from "@prisma/client";

import {
  isIdbUnavailable,
  openPacekeepDb,
  LOCAL_STORES,
} from "./db";
import {
  getLocalSyncCursor,
  putLocalSyncCursor,
  subscribeLocalStore,
} from "./store";
import type {
  LocalActivity,
  LocalMember,
  LocalNotification,
  LocalPlan,
  LocalPreferences,
  LocalTarget,
  LocalTask,
  LocalUser,
  LocalWorkspace,
} from "./types";

export type PullPayload = {
  ok: true;
  mode: "full" | "delta";
  serverTime: string;
  user: LocalUser;
  workspace: LocalWorkspace;
  memberships: { id: string; name: string; slug: string; role: "admin" | "member" }[];
  members: LocalMember[];
  plans: LocalPlan[];
  targets: LocalTarget[];
  tasks: LocalTask[];
  activity: LocalActivity[];
  notifications: LocalNotification[];
  unreadCount: number;
  preferences: LocalPreferences;
  // Only populated in delta mode. Each entry tells the client which
  // local row to drop (one of these entity types).
  tombstones: {
    entityType: TombstoneEntityType;
    entityId: string;
    deletedAt: string;
  }[];
};

type PullResponse = PullPayload | { ok: false; error: string };

const inflight = new Map<string, Promise<void>>();
function key(userId: string, workspaceId: string): string {
  return `${userId}:${workspaceId}`;
}

export async function hydrateFromServer(params: {
  userId: string;
  workspaceId: string;
  // Skip the sync-cursor and force a fresh full pull. Used by manual
  // refresh affordances and after a workspace deletion / sign-out
  // recovery where the local store may be in a bad state.
  force?: boolean;
}): Promise<void> {
  if (isIdbUnavailable()) return;
  const k = key(params.userId, params.workspaceId);
  const existing = inflight.get(k);
  if (existing) return existing;

  const promise = (async () => {
    try {
      // Read the prior cursor — if we have one and aren't forcing a
      // full pull, request a delta.
      let url = "/api/sync/pull";
      if (!params.force) {
        const cursor = await getLocalSyncCursor(
          params.userId,
          params.workspaceId,
        );
        if (cursor) {
          url = `/api/sync/pull?since=${encodeURIComponent(cursor.lastPulledAt)}`;
        }
      }

      const res = await fetch(url, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res.ok) return;
      const payload = (await res.json()) as PullResponse;
      if (!payload.ok) return;

      // Verify the server agrees on the session shape we asked for.
      // If the user switched workspaces mid-pull, the server's current
      // workspace differs from the one we requested; skip writing
      // and let the next trigger pull for the right scope.
      if (
        payload.user.id !== params.userId ||
        payload.workspace.id !== params.workspaceId
      ) {
        return;
      }

      if (payload.mode === "delta") {
        await applyDeltaToLocalStore(payload);
      } else {
        await applyFullToLocalStore(payload);
      }

      await putLocalSyncCursor({
        userId: params.userId,
        workspaceId: params.workspaceId,
        lastPulledAt: payload.serverTime,
      });
    } catch (err) {
      console.warn("[hydrate] pull failed", err);
    } finally {
      inflight.delete(k);
    }
  })();

  inflight.set(k, promise);
  return promise;
}

// --- FULL ---------------------------------------------------------

// First-pull / no-cursor / force=true. Replaces each scoped store
// wholesale.
async function applyFullToLocalStore(payload: PullPayload): Promise<void> {
  const db = await openPacekeepDb();
  const stores = [
    LOCAL_STORES.user,
    LOCAL_STORES.workspaces,
    LOCAL_STORES.members,
    LOCAL_STORES.plans,
    LOCAL_STORES.targets,
    LOCAL_STORES.tasks,
    LOCAL_STORES.activity,
    LOCAL_STORES.notifications,
    LOCAL_STORES.preferences,
  ];

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("hydrate tx aborted"));

    tx.objectStore(LOCAL_STORES.user).put(payload.user);

    tx.objectStore(LOCAL_STORES.workspaces).put(payload.workspace);
    for (const m of payload.memberships) {
      if (m.id === payload.workspace.id) continue;
      tx.objectStore(LOCAL_STORES.workspaces).put({
        id: m.id,
        name: m.name,
        slug: m.slug,
      });
    }

    const membersStore = tx.objectStore(LOCAL_STORES.members);
    clearScopedThenPut(
      membersStore,
      "by_workspace",
      IDBKeyRange.only(payload.workspace.id),
      () => {
        for (const m of payload.members) membersStore.put(m);
      },
    );
    for (const m of payload.memberships) {
      if (m.id === payload.workspace.id) continue;
      membersStore.put({
        workspaceId: m.id,
        userId: payload.user.id,
        name: payload.user.name,
        email: payload.user.email,
        role: m.role,
        joinedAt: payload.serverTime,
      });
    }

    const plansStore = tx.objectStore(LOCAL_STORES.plans);
    clearScopedThenPut(
      plansStore,
      "by_workspace",
      IDBKeyRange.only(payload.workspace.id),
      () => {
        for (const p of payload.plans) plansStore.put(p);
      },
    );

    const targetsStore = tx.objectStore(LOCAL_STORES.targets);
    clearScopedThenPut(
      targetsStore,
      "by_workspace",
      IDBKeyRange.only(payload.workspace.id),
      () => {
        for (const t of payload.targets) targetsStore.put(t);
      },
    );

    const tasksStore = tx.objectStore(LOCAL_STORES.tasks);
    clearScopedThenPut(
      tasksStore,
      "by_workspace",
      IDBKeyRange.only(payload.workspace.id),
      () => {
        for (const t of payload.tasks) tasksStore.put(t);
      },
    );

    const activityStore = tx.objectStore(LOCAL_STORES.activity);
    for (const a of payload.activity) activityStore.put(a);

    const notifsStore = tx.objectStore(LOCAL_STORES.notifications);
    clearScopedThenPut(
      notifsStore,
      "by_user_workspace_createdAt",
      IDBKeyRange.bound(
        [payload.user.id, payload.workspace.id, ""],
        [payload.user.id, payload.workspace.id, "￿"],
      ),
      () => {
        for (const n of payload.notifications) notifsStore.put(n);
      },
    );

    tx.objectStore(LOCAL_STORES.preferences).put(payload.preferences);
  });

  emitBulk(payload.user.id, payload.workspace.id);
}

// --- DELTA --------------------------------------------------------

// Subsequent pulls with a cursor. Merge changed rows (put), apply
// tombstones (delete), and still clear-and-put the bounded entities
// that can't be deltaed cleanly (members, notifications).
async function applyDeltaToLocalStore(payload: PullPayload): Promise<void> {
  const db = await openPacekeepDb();
  const stores = [
    LOCAL_STORES.user,
    LOCAL_STORES.workspaces,
    LOCAL_STORES.members,
    LOCAL_STORES.plans,
    LOCAL_STORES.targets,
    LOCAL_STORES.tasks,
    LOCAL_STORES.activity,
    LOCAL_STORES.notifications,
    LOCAL_STORES.preferences,
  ];

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("hydrate tx aborted"));

    tx.objectStore(LOCAL_STORES.user).put(payload.user);
    tx.objectStore(LOCAL_STORES.workspaces).put(payload.workspace);
    for (const m of payload.memberships) {
      if (m.id === payload.workspace.id) continue;
      tx.objectStore(LOCAL_STORES.workspaces).put({
        id: m.id,
        name: m.name,
        slug: m.slug,
      });
    }

    // Members & notifications: full replace (small + no clean delta key).
    const membersStore = tx.objectStore(LOCAL_STORES.members);
    clearScopedThenPut(
      membersStore,
      "by_workspace",
      IDBKeyRange.only(payload.workspace.id),
      () => {
        for (const m of payload.members) membersStore.put(m);
      },
    );
    for (const m of payload.memberships) {
      if (m.id === payload.workspace.id) continue;
      membersStore.put({
        workspaceId: m.id,
        userId: payload.user.id,
        name: payload.user.name,
        email: payload.user.email,
        role: m.role,
        joinedAt: payload.serverTime,
      });
    }

    const notifsStore = tx.objectStore(LOCAL_STORES.notifications);
    clearScopedThenPut(
      notifsStore,
      "by_user_workspace_createdAt",
      IDBKeyRange.bound(
        [payload.user.id, payload.workspace.id, ""],
        [payload.user.id, payload.workspace.id, "￿"],
      ),
      () => {
        for (const n of payload.notifications) notifsStore.put(n);
      },
    );

    // Plans / targets / activity: merge (put, don't clear). Existing
    // rows that weren't updated stay; updated rows get overwritten;
    // new rows get inserted.
    const plansStore = tx.objectStore(LOCAL_STORES.plans);
    for (const p of payload.plans) plansStore.put(p);

    const targetsStore = tx.objectStore(LOCAL_STORES.targets);
    for (const t of payload.targets) targetsStore.put(t);

    const tasksStore = tx.objectStore(LOCAL_STORES.tasks);
    for (const t of payload.tasks) tasksStore.put(t);

    const activityStore = tx.objectStore(LOCAL_STORES.activity);
    for (const a of payload.activity) activityStore.put(a);

    // Tombstones: each one tells us a server-side hard-delete happened
    // since the last pull. Apply as a local delete on the right store.
    for (const t of payload.tombstones) {
      switch (t.entityType) {
        case "target":
          targetsStore.delete(t.entityId);
          break;
        case "task":
          tasksStore.delete(t.entityId);
          break;
        case "member":
          // member rows are keyed by [workspaceId, userId]; the entityId
          // is the userId.
          membersStore.delete([payload.workspace.id, t.entityId]);
          break;
      }
    }

    tx.objectStore(LOCAL_STORES.preferences).put(payload.preferences);
  });

  emitBulk(payload.user.id, payload.workspace.id);
}

// --- helpers ------------------------------------------------------

function clearScopedThenPut(
  store: IDBObjectStore,
  indexName: string,
  range: IDBKeyRange,
  onCleared: () => void,
): void {
  const idx = store.index(indexName);
  const req = idx.openKeyCursor(range);
  req.onsuccess = () => {
    const cursor = req.result;
    if (cursor) {
      store.delete(cursor.primaryKey);
      cursor.continue();
    } else {
      onCleared();
    }
  };
}

function emitBulk(userId: string, workspaceId: string): void {
  if (typeof window === "undefined") return;
  void subscribeLocalStore;
  window.dispatchEvent(
    new CustomEvent("pacekeep:local-store-change", {
      detail: { kind: "bulk", userId, workspaceId },
    }),
  );
  if (typeof BroadcastChannel !== "undefined") {
    const c = new BroadcastChannel("pacekeep:local-store");
    c.postMessage({ kind: "bulk", userId, workspaceId });
    c.close();
  }
}
