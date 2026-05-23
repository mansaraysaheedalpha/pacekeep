"use client";

// Pull the current user's workspace data from the server and write
// every row into the L3 local read-model store. Called on sign-in and
// on workspace switch via HydrationController.
//
// Idempotent: re-runs overwrite existing rows. Safe to call many
// times — the only cost is one server round-trip + a batch of
// IndexedDB writes. We track lastPulledAt per (userId, workspaceId)
// in a sync cursor so a future delta-sync slab can ask "give me
// everything since X" instead of pulling the world.

import {
  isIdbUnavailable,
  openPacekeepDb,
  LOCAL_STORES,
} from "./db";
import {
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
  LocalUser,
  LocalWorkspace,
} from "./types";

export type PullPayload = {
  ok: true;
  serverTime: string;
  user: LocalUser;
  workspace: LocalWorkspace;
  // Membership rows have a slightly different shape on the wire
  // (one per workspace this user belongs to). We translate below.
  memberships: { id: string; name: string; slug: string; role: "admin" | "member" }[];
  members: LocalMember[];
  plans: LocalPlan[];
  targets: LocalTarget[];
  activity: LocalActivity[];
  notifications: LocalNotification[];
  unreadCount: number;
  preferences: LocalPreferences;
};

type PullResponse = PullPayload | { ok: false; error: string };

// Single in-flight pull per (userId, workspaceId) so two near-simultaneous
// triggers (mount + online event) don't double-pull.
const inflight = new Map<string, Promise<void>>();

function key(userId: string, workspaceId: string): string {
  return `${userId}:${workspaceId}`;
}

export async function hydrateFromServer(params: {
  userId: string;
  workspaceId: string;
  // Skip the cache-staleness gate; force a fresh pull regardless of
  // how recently we synced. Used by manual "refresh" affordances.
  force?: boolean;
}): Promise<void> {
  if (isIdbUnavailable()) return;
  const k = key(params.userId, params.workspaceId);
  const existing = inflight.get(k);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const res = await fetch("/api/sync/pull", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res.ok) return;
      const payload = (await res.json()) as PullResponse;
      if (!payload.ok) return;

      // Verify the server agrees on the session shape we're hydrating
      // for. If the user switched workspaces mid-pull, the server's
      // current workspace might differ from the one we asked about.
      // Skip writing — the next trigger will pull for the right scope.
      if (
        payload.user.id !== params.userId ||
        payload.workspace.id !== params.workspaceId
      ) {
        return;
      }

      await writePullToLocalStore(payload);

      await putLocalSyncCursor({
        userId: params.userId,
        workspaceId: params.workspaceId,
        lastPulledAt: payload.serverTime,
      });
    } catch (err) {
      // Offline / 401 / parse errors — leave the local store as-is.
      // The OfflineIndicator will surface offline-ness; the next
      // online event re-triggers hydration via the controller.
      console.warn("[hydrate] pull failed", err);
    } finally {
      inflight.delete(k);
    }
  })();

  inflight.set(k, promise);
  return promise;
}

// One big transaction across all read-model stores. We choose
// "clear + write" over "diff + patch" for simplicity: the bulk pull
// is canonical for what the workspace contains at server-time. A
// future delta-sync slab will switch to "merge by updatedAt" so we
// don't blow away locally-queued mutations not yet drained.
async function writePullToLocalStore(payload: PullPayload): Promise<void> {
  const db = await openPacekeepDb();
  const stores = [
    LOCAL_STORES.user,
    LOCAL_STORES.workspaces,
    LOCAL_STORES.members,
    LOCAL_STORES.plans,
    LOCAL_STORES.targets,
    LOCAL_STORES.activity,
    LOCAL_STORES.notifications,
    LOCAL_STORES.preferences,
  ];

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("hydrate tx aborted"));

    // User: just put.
    tx.objectStore(LOCAL_STORES.user).put(payload.user);

    // Workspaces: put the current workspace. Other workspaces the user
    // belongs to come from memberships — also put a stub for each so
    // the workspace switcher can name them without an extra pull.
    tx.objectStore(LOCAL_STORES.workspaces).put(payload.workspace);
    for (const m of payload.memberships) {
      if (m.id === payload.workspace.id) continue;
      tx.objectStore(LOCAL_STORES.workspaces).put({
        id: m.id,
        name: m.name,
        slug: m.slug,
      });
    }

    // Members for the current workspace — replace everything for this
    // (workspaceId,) scope. Easiest to clear-and-put for THIS
    // workspace's members only, without touching other workspaces'
    // member rows.
    const membersStore = tx.objectStore(LOCAL_STORES.members);
    const membersIdx = membersStore.index("by_workspace");
    const deleteReq = membersIdx.openKeyCursor(
      IDBKeyRange.only(payload.workspace.id),
    );
    deleteReq.onsuccess = () => {
      const cursor = deleteReq.result;
      if (cursor) {
        membersStore.delete(cursor.primaryKey);
        cursor.continue();
      } else {
        for (const m of payload.members) membersStore.put(m);
      }
    };

    // Memberships also produce a row in members for OTHER workspaces
    // so the switcher knows the user's role there. We model this with
    // a synthetic member row keyed by [otherWsId, userId].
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

    // Plans for this workspace — replace.
    const plansStore = tx.objectStore(LOCAL_STORES.plans);
    const plansIdx = plansStore.index("by_workspace");
    const plansDel = plansIdx.openKeyCursor(
      IDBKeyRange.only(payload.workspace.id),
    );
    plansDel.onsuccess = () => {
      const cursor = plansDel.result;
      if (cursor) {
        plansStore.delete(cursor.primaryKey);
        cursor.continue();
      } else {
        for (const p of payload.plans) plansStore.put(p);
      }
    };

    // Targets for this workspace — replace.
    const targetsStore = tx.objectStore(LOCAL_STORES.targets);
    const targetsIdx = targetsStore.index("by_workspace");
    const targetsDel = targetsIdx.openKeyCursor(
      IDBKeyRange.only(payload.workspace.id),
    );
    targetsDel.onsuccess = () => {
      const cursor = targetsDel.result;
      if (cursor) {
        targetsStore.delete(cursor.primaryKey);
        cursor.continue();
      } else {
        for (const t of payload.targets) targetsStore.put(t);
      }
    };

    // Activity: just put (no easy "delete by workspace" — the rows
    // share keyspace with other workspaces if we ever support per-
    // user sync; for now the put-only is fine since the server cap
    // bounds the row count).
    const activityStore = tx.objectStore(LOCAL_STORES.activity);
    for (const a of payload.activity) activityStore.put(a);

    // Notifications: replace for this user+workspace scope. The
    // by_user_workspace_createdAt index lets us scan the right range.
    const notifsStore = tx.objectStore(LOCAL_STORES.notifications);
    const notifsIdx = notifsStore.index("by_user_workspace_createdAt");
    const notifsDel = notifsIdx.openKeyCursor(
      IDBKeyRange.bound(
        [payload.user.id, payload.workspace.id, ""],
        [payload.user.id, payload.workspace.id, "￿"],
      ),
    );
    notifsDel.onsuccess = () => {
      const cursor = notifsDel.result;
      if (cursor) {
        notifsStore.delete(cursor.primaryKey);
        cursor.continue();
      } else {
        for (const n of payload.notifications) notifsStore.put(n);
      }
    };

    tx.objectStore(LOCAL_STORES.preferences).put(payload.preferences);
  });

  // Single bulk event so subscribers re-read once rather than per-store.
  // We piggy-back on subscribeLocalStore's existing channel by emitting
  // a "bulk" event after the tx commits.
  emitBulk(payload.user.id, payload.workspace.id);
}

// We import subscribeLocalStore for the side-effect of opening the
// channel; emit a bulk event without needing to expose the channel.
// Quick-and-dirty: dispatch via the same window event subscribers
// already listen for.
function emitBulk(userId: string, workspaceId: string): void {
  if (typeof window === "undefined") return;
  // Touch the import so tree-shaking doesn't drop it. The channel
  // initialisation happens on first subscribe; the bulk emit below
  // goes through the same window event.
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
