"use client";

import type {
  EnqueueInput,
  MutationStatus,
  QueuedMutation,
} from "./types";

// IndexedDB-backed FIFO queue for offline mutations. One object store
// keyed by clientOpId. We deliberately don't pull Dexie or another
// dependency for ~100 lines of storage code.
//
// Threading: the queue runs in the main thread (the service worker
// path is intentionally not used — mutations need access to NextAuth
// cookies, which the SW would also have but is unnecessary complexity).
//
// SSR / Node safety: every exported function returns null / no-ops when
// `indexedDB` is undefined so server-rendered components can import
// the types without runtime errors.

const DB_NAME = "pacekeep";
const DB_VERSION = 1;
const STORE = "mutations";
const IDX_USER_WORKSPACE_STATUS = "userId_workspaceId_status_createdAt";
const IDX_USER_WORKSPACE = "userId_workspaceId_createdAt";

// BroadcastChannel notifies other tabs / hooks of queue changes so the
// UI re-reads when a mutation transitions state. Falls back to a
// no-op when not supported (older Safari).
const CHANNEL_NAME = "pacekeep:queue";
let channel: BroadcastChannel | null = null;
function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined") return null;
  if (typeof BroadcastChannel === "undefined") return null;
  if (!channel) channel = new BroadcastChannel(CHANNEL_NAME);
  return channel;
}

export type QueueChangeEvent = {
  kind: "enqueue" | "status" | "clear";
  clientOpId?: string;
  userId?: string;
  workspaceId?: string;
};

function emit(event: QueueChangeEvent): void {
  const c = getChannel();
  if (c) c.postMessage(event);
  // Same-tab dispatch — BroadcastChannel doesn't fire to its own sender.
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<QueueChangeEvent>("pacekeep:queue-change", {
        detail: event,
      }),
    );
  }
}

// Subscribe to queue-change events. Returns an unsubscribe fn.
export function subscribeQueueChanges(
  handler: (e: QueueChangeEvent) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const onLocal = (ev: Event) => {
    const ce = ev as CustomEvent<QueueChangeEvent>;
    if (ce.detail) handler(ce.detail);
  };
  window.addEventListener("pacekeep:queue-change", onLocal);
  const c = getChannel();
  const onRemote = (msg: MessageEvent<QueueChangeEvent>) => {
    if (msg.data) handler(msg.data);
  };
  c?.addEventListener("message", onRemote);
  return () => {
    window.removeEventListener("pacekeep:queue-change", onLocal);
    c?.removeEventListener("message", onRemote);
  };
}

// --- low-level IndexedDB ----------------------------------------------

let dbPromise: Promise<IDBDatabase> | null = null;

function isUnavailable(): boolean {
  return typeof window === "undefined" || typeof indexedDB === "undefined";
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "clientOpId" });
        // Compound index for "list pending mutations for this user in this
        // workspace, ordered by createdAt".
        store.createIndex(
          IDX_USER_WORKSPACE_STATUS,
          ["userId", "workspaceId", "status", "createdAt"],
        );
        // For "list everything for this user+workspace" (sync UI debug).
        store.createIndex(
          IDX_USER_WORKSPACE,
          ["userId", "workspaceId", "createdAt"],
        );
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB upgrade blocked"));
  });
  return dbPromise;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => T | Promise<T>,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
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

// --- public API --------------------------------------------------------

export async function enqueueMutation(input: EnqueueInput): Promise<void> {
  if (isUnavailable()) return;
  const now = Date.now();
  const row: QueuedMutation = {
    ...input,
    status: "pending",
    attempts: 0,
    lastError: null,
    serverResult: null,
    createdAt: now,
    updatedAt: now,
  };
  await withStore("readwrite", (store) => wrap(store.add(row)));
  emit({
    kind: "enqueue",
    clientOpId: input.clientOpId,
    userId: input.userId,
    workspaceId: input.workspaceId,
  });
}

export async function getMutation(
  clientOpId: string,
): Promise<QueuedMutation | null> {
  if (isUnavailable()) return null;
  const row = await withStore("readonly", (store) =>
    wrap(store.get(clientOpId)),
  );
  return (row as QueuedMutation | undefined) ?? null;
}

// FIFO list of mutations for this user+workspace. Order: createdAt ASC.
export async function listMutations(params: {
  userId: string;
  workspaceId: string;
  status?: MutationStatus;
}): Promise<QueuedMutation[]> {
  if (isUnavailable()) return [];
  return withStore("readonly", (store) => {
    return new Promise<QueuedMutation[]>((resolve, reject) => {
      const out: QueuedMutation[] = [];
      const range = params.status
        ? IDBKeyRange.bound(
            [params.userId, params.workspaceId, params.status, -Infinity],
            [params.userId, params.workspaceId, params.status, Infinity],
          )
        : IDBKeyRange.bound(
            [params.userId, params.workspaceId, -Infinity],
            [params.userId, params.workspaceId, Infinity],
          );
      const indexName = params.status
        ? IDX_USER_WORKSPACE_STATUS
        : IDX_USER_WORKSPACE;
      const req = store.index(indexName).openCursor(range, "next");
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          out.push(cursor.value as QueuedMutation);
          cursor.continue();
        } else {
          resolve(out);
        }
      };
      req.onerror = () => reject(req.error);
    });
  });
}

export async function markStatus(
  clientOpId: string,
  status: MutationStatus,
  opts: {
    error?: string | null;
    incrementAttempts?: boolean;
    serverResult?: unknown;
  } = {},
): Promise<void> {
  if (isUnavailable()) return;
  let workspaceId: string | undefined;
  let userId: string | undefined;
  await withStore("readwrite", (store) => {
    return new Promise<void>((resolve, reject) => {
      const getReq = store.get(clientOpId);
      getReq.onerror = () => reject(getReq.error);
      getReq.onsuccess = () => {
        const row = getReq.result as QueuedMutation | undefined;
        if (!row) {
          resolve(); // nothing to do — silently no-op
          return;
        }
        userId = row.userId;
        workspaceId = row.workspaceId;
        const next: QueuedMutation = {
          ...row,
          status,
          lastError:
            opts.error === undefined ? row.lastError : opts.error ?? null,
          attempts: opts.incrementAttempts ? row.attempts + 1 : row.attempts,
          serverResult:
            opts.serverResult === undefined ? row.serverResult : opts.serverResult,
          updatedAt: Date.now(),
        };
        const putReq = store.put(next);
        putReq.onsuccess = () => resolve();
        putReq.onerror = () => reject(putReq.error);
      };
    });
  });
  emit({ kind: "status", clientOpId, userId, workspaceId });
}

// Remove an entry entirely. Used after `applied` has been observed for
// long enough by the UI, or to purge a `conflict` after the user
// dismisses it.
export async function deleteMutation(clientOpId: string): Promise<void> {
  if (isUnavailable()) return;
  let workspaceId: string | undefined;
  let userId: string | undefined;
  await withStore("readwrite", (store) => {
    return new Promise<void>((resolve, reject) => {
      const getReq = store.get(clientOpId);
      getReq.onerror = () => reject(getReq.error);
      getReq.onsuccess = () => {
        const row = getReq.result as QueuedMutation | undefined;
        if (row) {
          userId = row.userId;
          workspaceId = row.workspaceId;
        }
        const delReq = store.delete(clientOpId);
        delReq.onsuccess = () => resolve();
        delReq.onerror = () => reject(delReq.error);
      };
    });
  });
  emit({ kind: "status", clientOpId, userId, workspaceId });
}

// Wipe all mutations for a (user, workspace?). Called on sign-out and
// workspace switch — same call sites where queryClient.clear() and
// flushPageCache() fire. We don't want a queue from another session
// draining into this one.
export async function clearMutationsFor(params: {
  userId: string;
  workspaceId?: string;
}): Promise<void> {
  if (isUnavailable()) return;
  await withStore("readwrite", (store) => {
    return new Promise<void>((resolve, reject) => {
      const all = store.openCursor();
      all.onerror = () => reject(all.error);
      all.onsuccess = () => {
        const cursor = all.result;
        if (!cursor) {
          resolve();
          return;
        }
        const row = cursor.value as QueuedMutation;
        const match =
          row.userId === params.userId &&
          (!params.workspaceId || row.workspaceId === params.workspaceId);
        if (match) cursor.delete();
        cursor.continue();
      };
    });
  });
  emit({
    kind: "clear",
    userId: params.userId,
    workspaceId: params.workspaceId,
  });
}

// Generate a client-side op id. Uses crypto.randomUUID() where
// available; falls back to a Math.random() v4 shape for ancient
// browsers (correctness depends on uniqueness, not security).
export function newClientOpId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  // RFC 4122 v4 minus the cryptographic strength.
  const hex = (n: number) => Math.floor(Math.random() * 16 ** n)
    .toString(16)
    .padStart(n, "0");
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${(8 + Math.floor(Math.random() * 4)).toString(16)}${hex(3)}-${hex(12)}`;
}
