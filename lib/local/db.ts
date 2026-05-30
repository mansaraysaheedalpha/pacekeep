"use client";

// Single source of truth for the Pacekeep IndexedDB connection.
// Both the L2 mutation queue (lib/offline/queue.ts) and the L3
// local-first read model (lib/local/store.ts) live in the same
// database. They MUST open at the same version with the same upgrade
// handler — otherwise the second caller's open() throws VersionError
// after the first one has upgraded.
//
// Add new stores by bumping DB_VERSION and adding a branch inside
// onupgradeneeded that creates them cumulatively. A fresh install
// going straight to the latest version runs every branch in order
// and gets a complete schema.

export const DB_NAME = "pacekeep";
export const DB_VERSION = 5;

// Store names — referenced by both queue.ts and store.ts.
export const QUEUE_STORE = "mutations";
export const LOCAL_STORES = {
  user: "local_user",
  workspaces: "local_workspaces",
  members: "local_members",
  plans: "local_plans",
  targets: "local_targets",
  tasks: "local_tasks",
  activity: "local_activity",
  notifications: "local_notifications",
  preferences: "local_preferences",
  syncCursors: "local_sync_cursors",
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

export function isIdbUnavailable(): boolean {
  return typeof window === "undefined" || typeof indexedDB === "undefined";
}

export function openPacekeepDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const oldVersion = (event.oldVersion ?? 0) | 0;

      // --- v1: the L2 mutation queue --------------------------------
      if (oldVersion < 1 && !db.objectStoreNames.contains(QUEUE_STORE)) {
        const m = db.createObjectStore(QUEUE_STORE, { keyPath: "clientOpId" });
        m.createIndex(
          "userId_workspaceId_status_createdAt",
          ["userId", "workspaceId", "status", "createdAt"],
        );
        m.createIndex(
          "userId_workspaceId_createdAt",
          ["userId", "workspaceId", "createdAt"],
        );
      }

      // --- v2: local-first read model -------------------------------
      if (oldVersion < 2) {
        if (!db.objectStoreNames.contains(LOCAL_STORES.user)) {
          db.createObjectStore(LOCAL_STORES.user, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(LOCAL_STORES.workspaces)) {
          db.createObjectStore(LOCAL_STORES.workspaces, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(LOCAL_STORES.members)) {
          const m = db.createObjectStore(LOCAL_STORES.members, {
            keyPath: ["workspaceId", "userId"],
          });
          m.createIndex("by_user", "userId");
          m.createIndex("by_workspace", "workspaceId");
        }
        if (!db.objectStoreNames.contains(LOCAL_STORES.plans)) {
          const p = db.createObjectStore(LOCAL_STORES.plans, { keyPath: "id" });
          p.createIndex("by_workspace", "workspaceId");
        }
        if (!db.objectStoreNames.contains(LOCAL_STORES.targets)) {
          const t = db.createObjectStore(LOCAL_STORES.targets, { keyPath: "id" });
          t.createIndex("by_plan", "planId");
          t.createIndex("by_workspace", "workspaceId");
        }
        if (!db.objectStoreNames.contains(LOCAL_STORES.activity)) {
          const a = db.createObjectStore(LOCAL_STORES.activity, { keyPath: "id" });
          a.createIndex("by_target_createdAt", ["targetId", "createdAt"]);
        }
        if (!db.objectStoreNames.contains(LOCAL_STORES.notifications)) {
          const n = db.createObjectStore(LOCAL_STORES.notifications, {
            keyPath: "id",
          });
          n.createIndex(
            "by_user_workspace_createdAt",
            ["userId", "workspaceId", "createdAt"],
          );
        }
        if (!db.objectStoreNames.contains(LOCAL_STORES.preferences)) {
          db.createObjectStore(LOCAL_STORES.preferences, { keyPath: "userId" });
        }
        if (!db.objectStoreNames.contains(LOCAL_STORES.syncCursors)) {
          db.createObjectStore(LOCAL_STORES.syncCursors, {
            keyPath: ["userId", "workspaceId"],
          });
        }
      }

      // --- v3: v2 tasks store -----------------------------------------
      // by_target — for the per-target Tasks section under target detail.
      // by_workspace — for the "My tasks" cross-target view (filtered
      //   client-side by assigneeUserId; an explicit by_workspace_assignee
      //   compound index would be tidier, but workspace task counts are
      //   small enough that a single workspace cursor is cheap).
      if (oldVersion < 3) {
        if (!db.objectStoreNames.contains(LOCAL_STORES.tasks)) {
          const t = db.createObjectStore(LOCAL_STORES.tasks, { keyPath: "id" });
          t.createIndex("by_target", "targetId");
          t.createIndex("by_workspace", "workspaceId");
        }
      }

      // --- v4: by_team index on the existing targets store ----------
      // Drives useLocalTargetsForTeam (team-detail recent-targets list).
      // Existing target rows are indexed automatically when the index
      // is created — no migration of data needed.
      if (oldVersion < 4) {
        const tx = req.transaction;
        if (tx && db.objectStoreNames.contains(LOCAL_STORES.targets)) {
          const targets = tx.objectStore(LOCAL_STORES.targets);
          if (!targets.indexNames.contains("by_team")) {
            targets.createIndex("by_team", "teamId");
          }
        }
      }

      // --- v5: multi-assignee on tasks ------------------------------
      // The LocalTask row shape moved from { assigneeUserId,
      // assigneeName } (singular) to { assignees: Array<{userId,name}> }.
      // We drop and recreate the tasks store rather than try to
      // upgrade rows in place — the next sync pull rehydrates from
      // the server, and predicted-apply for pending L2 mutations
      // refills from the queue. Indexes are recreated identically.
      if (oldVersion < 5) {
        if (db.objectStoreNames.contains(LOCAL_STORES.tasks)) {
          db.deleteObjectStore(LOCAL_STORES.tasks);
        }
        const t = db.createObjectStore(LOCAL_STORES.tasks, { keyPath: "id" });
        t.createIndex("by_target", "targetId");
        t.createIndex("by_workspace", "workspaceId");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () =>
      reject(new Error("Pacekeep IndexedDB upgrade blocked by another tab"));
  });
  return dbPromise;
}

export function wrapIdbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
