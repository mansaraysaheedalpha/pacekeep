"use client";

import {
  deleteMutation,
  enqueueMutation,
  getMutation,
  listMutations,
  markStatus,
  newClientOpId,
  subscribeQueueChanges,
} from "./queue";
import { executeMutation, type ServerActionResult } from "./dispatcher";
import {
  applyMutationToLocalStore,
  captureSnapshot,
  restoreSnapshot,
  writePredictedActivity,
} from "@/lib/local/apply";
import type {
  EnqueueInput,
  MutationStatus,
  QueuedMutation,
  QueueableAction,
} from "./types";

// Drain runs at most one at a time. A second concurrent drain call (e.g.
// from an online event firing while a manual drain is mid-flight) is a
// no-op — it just returns the in-flight promise.
let drainInFlight: Promise<void> | null = null;

// Cap retries before a mutation is parked as "conflict". The drain
// stops on the first network error anyway (no point retrying when
// offline), so this cap only really fires for transient server errors.
const MAX_ATTEMPTS = 5;

// How long to keep `applied` entries before purging. Just enough for
// any UI that wants to render "synced" briefly.
const APPLIED_GRACE_MS = 30_000;

// Distinguish a transient transport error (network gone, server 5xx) from
// a "real" failure (4xx, validation error, target deleted). Server actions
// return structured `{ok: false, fieldErrors}` for the latter; thrown
// promises for the former.
type DrainStep =
  | { kind: "applied"; result: ServerActionResult }
  | { kind: "conflict"; error: string }
  | { kind: "retry"; error: string };

async function step(mutation: QueuedMutation): Promise<DrainStep> {
  let result: ServerActionResult;
  try {
    result = await executeMutation({
      action: mutation.action,
      args: mutation.args,
      clientOpId: mutation.clientOpId,
    });
  } catch (err) {
    // Network error / fetch failure — retry later.
    return {
      kind: "retry",
      error: err instanceof Error ? err.message : String(err),
    };
  }
  if (result.ok) {
    return { kind: "applied", result };
  }
  // Structured failure from the server (Zod / not-found / read-only).
  // Not worth retrying without user intervention.
  const message =
    (result.fieldErrors.form as string | undefined) ??
    Object.values(result.fieldErrors).find(Boolean) ??
    "Couldn't save this change.";
  return { kind: "conflict", error: message };
}

// Process pending mutations for the given (userId, workspaceId), FIFO,
// one at a time. Bails the loop on the first transport error so we don't
// spin against a dead network.
export async function drainQueue(params: {
  userId: string;
  workspaceId: string;
}): Promise<void> {
  if (drainInFlight) return drainInFlight;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;

  drainInFlight = (async () => {
    try {
      while (true) {
        // Re-read each iteration so we pick up new enqueues during drain.
        const pending = await listMutations({
          userId: params.userId,
          workspaceId: params.workspaceId,
          status: "pending",
        });
        if (pending.length === 0) break;

        const next = pending[0]!;
        await markStatus(next.clientOpId, "sending");
        const outcome = await step(next);

        if (outcome.kind === "applied") {
          const serverData = outcome.result.ok ? outcome.result.data : null;
          await markStatus(next.clientOpId, "applied", {
            // Persist the server's response so waitForMutation can
            // hand it back to a caller that's still awaiting (online
            // path) or so a per-row sync hook can reconcile to the
            // server-confirmed shape (offline-then-online path).
            serverResult: serverData,
          });
          // Reconcile the local read-model store to the server-confirmed
          // shape. Errors swallowed — the queue's source-of-truth is the
          // server; a local-store hiccup doesn't undo the apply.
          if (serverData !== null) {
            try {
              await applyMutationToLocalStore({
                action: next.action,
                args: next.args,
                clientOpId: next.clientOpId,
                source: "server",
                serverResult: serverData,
                userId: next.userId,
                workspaceId: next.workspaceId,
              });
            } catch (err) {
              console.warn("[local-store] server apply failed", err);
            }
          }
          // Purge after a grace window so the UI can briefly show "synced".
          setTimeout(() => {
            void deleteMutation(next.clientOpId);
          }, APPLIED_GRACE_MS);
          continue;
        }

        if (outcome.kind === "retry") {
          const nextAttempts = next.attempts + 1;
          const nextStatus: MutationStatus =
            nextAttempts >= MAX_ATTEMPTS ? "conflict" : "pending";
          await markStatus(next.clientOpId, nextStatus, {
            error: outcome.error,
            incrementAttempts: true,
          });
          // Stop the loop — the next drain trigger (online event or
          // manual kick) will pick up where we left off.
          break;
        }

        // conflict
        await markStatus(next.clientOpId, "conflict", {
          error: outcome.error,
        });
        // Roll back the predicted local-store change using the snapshot
        // captured at enqueue-time. Cheap (one IndexedDB write) and
        // precise (only the row this mutation touched, not the whole
        // workspace).
        try {
          await restoreSnapshot(next.snapshot);
        } catch (err) {
          console.warn("[local-store] snapshot restore failed", err);
        }
        // Snapshot chains: if later pending mutations targeted the same
        // row, A's restore just wiped their predictions too. Re-apply
        // them against the now-restored state so the UI keeps showing
        // what the user *intended* — they're still queued and will
        // drain normally once the user dismisses A's conflict.
        try {
          const followups = await listMutations({
            userId: params.userId,
            workspaceId: params.workspaceId,
            status: "pending",
          });
          // For a createTarget / createTask conflict, later mutations
          // that referenced the temp id (next.clientOpId) targeted the
          // row that just got un-created. Skip them — restoreSnapshot
          // deleted the temp row, so a re-apply would write a new row
          // from partial args. Cleaner to leave the queue and let the
          // user dismiss A; the drain then processes the followups and
          // each fails on the server with "row not found", surfacing
          // its own conflict the user dismisses individually.
          const targetIdToReplay =
            next.action === "createTarget" || next.action === "createTask"
              ? null
              : next.targetId;
          if (targetIdToReplay) {
            for (const m of followups) {
              if (m.clientOpId === next.clientOpId) continue;
              if (m.targetId !== targetIdToReplay) continue;
              try {
                await applyMutationToLocalStore({
                  action: m.action,
                  args: m.args,
                  clientOpId: m.clientOpId,
                  source: "predicted",
                  userId: m.userId,
                  workspaceId: m.workspaceId,
                });
              } catch (replayErr) {
                console.warn(
                  "[local-store] replay of later mutation failed",
                  replayErr,
                );
              }
            }
          }
        } catch (err) {
          console.warn("[local-store] chain replay scan failed", err);
        }
        // Conflict halts the queue. The user must dismiss the entry
        // (ConflictBanner) before later mutations can drain.
        break;
      }
    } finally {
      drainInFlight = null;
    }
  })();

  return drainInFlight;
}

// Enqueue a mutation and immediately try to drain it. Returns the queued
// row's clientOpId so the call site can await its resolution if it
// wants synchronous-feeling online behavior.
export async function enqueueAndDispatch(
  input: Omit<EnqueueInput, "clientOpId" | "snapshot"> & {
    clientOpId?: string;
  },
): Promise<{ clientOpId: string }> {
  const clientOpId = input.clientOpId ?? newClientOpId();

  // Capture the pre-mutation state BEFORE we apply the predicted write,
  // so the snapshot reflects truth-at-enqueue-time. Stored on the
  // queue row; restoreSnapshot uses it to undo on conflict.
  let snapshot: unknown = null;
  try {
    snapshot = await captureSnapshot(input.action, input.args, clientOpId);
  } catch (err) {
    console.warn("[local-store] snapshot capture failed", err);
  }

  await enqueueMutation({ ...input, clientOpId, snapshot });

  // Apply the predicted state to the local read-model store. Online
  // mutations will quickly be overwritten by the server-confirmed shape
  // when the drain finishes; offline mutations stand until reconnect.
  // Errors swallowed — the queue is canonical; a local-store hiccup
  // doesn't undo the enqueue.
  try {
    await applyMutationToLocalStore({
      action: input.action,
      args: input.args,
      clientOpId,
      source: "predicted",
      userId: input.userId,
      workspaceId: input.workspaceId,
    });
    // Predicted activity row so the Target Detail activity log updates
    // instantly. Server-canonical rows arrive via the next hydration.
    await writePredictedActivity({
      action: input.action,
      args: input.args,
      clientOpId,
      source: "predicted",
      userId: input.userId,
      workspaceId: input.workspaceId,
    });
  } catch (err) {
    console.warn("[local-store] predicted apply failed", err);
  }

  // Fire-and-forget. The caller can subscribe to queue events to await
  // a specific entry's resolution (see waitForMutation below).
  void drainQueue({ userId: input.userId, workspaceId: input.workspaceId });
  return { clientOpId };
}

export type ResolvedMutation =
  | { kind: "applied"; clientOpId: string; serverResult: unknown }
  | { kind: "conflict"; clientOpId: string; error: string };

// Wait for a specific queued mutation to reach a terminal state
// (`applied` or `conflict`). Resolves never if the mutation is purged
// or stays `pending` forever — the caller must impose its own timeout
// (e.g., "if offline after 200ms, treat as queued and return optimistic
// stub").
export function waitForMutation(clientOpId: string): Promise<ResolvedMutation> {
  return new Promise((resolve) => {
    const unsubscribe = subscribeQueueChanges((event) => {
      if (event.kind === "status" && event.clientOpId === clientOpId) {
        void getMutation(clientOpId).then((row) => {
          if (!row) return;
          if (row.status === "applied") {
            unsubscribe();
            resolve({
              kind: "applied",
              clientOpId,
              serverResult: row.serverResult,
            });
          } else if (row.status === "conflict") {
            unsubscribe();
            resolve({
              kind: "conflict",
              clientOpId,
              error: row.lastError ?? "Couldn't save this change.",
            });
          }
        });
      }
    });
  });
}

// The dispatcher entry point used by call sites. Returns synchronously-
// feeling result when online, or a "queued" signal when offline.
//
//   { kind: "applied",  /* server confirmed */ }
//   { kind: "queued",   /* stored locally, will drain when online */ }
//   { kind: "conflict", /* server rejected — UI surfaces error */ }
//
// Online-but-slow: we wait up to `onlineTimeoutMs` for the queue to
// drain this entry. If it doesn't finish in time, treat as queued (the
// drain loop will continue in the background).
export type DispatchOutcome =
  | { kind: "applied"; clientOpId: string; serverResult: unknown }
  | { kind: "queued"; clientOpId: string }
  | { kind: "conflict"; clientOpId: string; error: string };

export async function dispatchMutation(params: {
  action: QueueableAction;
  args: Record<string, unknown>;
  userId: string;
  workspaceId: string;
  targetId: string | null;
  planId: string | null;
  onlineTimeoutMs?: number;
}): Promise<DispatchOutcome> {
  const offline =
    typeof navigator !== "undefined" && navigator.onLine === false;

  const { clientOpId } = await enqueueAndDispatch({
    action: params.action,
    args: params.args,
    userId: params.userId,
    workspaceId: params.workspaceId,
    targetId: params.targetId,
    planId: params.planId,
  });

  if (offline) {
    return { kind: "queued", clientOpId };
  }

  const timeoutMs = params.onlineTimeoutMs ?? 8000;
  const race = await Promise.race<DispatchOutcome | { kind: "timeout" }>([
    waitForMutation(clientOpId),
    new Promise((r) => setTimeout(() => r({ kind: "timeout" }), timeoutMs)),
  ]);

  if (race.kind === "timeout") return { kind: "queued", clientOpId };
  return race;
}
