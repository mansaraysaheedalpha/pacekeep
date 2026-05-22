// Public types for the offline mutation queue.
//
// Kept separate from queue.ts so server-only code can import these types
// (e.g., to share the action-name string union with the server action
// dispatcher) without pulling IndexedDB DOM types.

// Mutations we know how to queue and replay. Mirrors the five target
// actions in app/_actions/targets.ts. New mutations must be added here
// AND in the action dispatcher in Slab 3, AND in the server action's
// withIdempotency `action` label.
export const QUEUEABLE_ACTIONS = [
  "updateTargetStatus",
  "updateTarget",
  "assignTarget",
  "createTarget",
  "deleteTarget",
] as const;
export type QueueableAction = (typeof QUEUEABLE_ACTIONS)[number];

// State machine for a queued mutation.
//
//   pending  — sitting in the queue, waiting for the drain loop.
//   sending  — actively in-flight to the server. Transient.
//   applied  — server confirmed (first apply or replay). Kept briefly
//              so the UI can render "synced" before we purge.
//   failed   — last attempt threw a network/server error; will retry
//              on next drain. `lastError` carries the message.
//   conflict — terminal: server returned a structured failure that
//              isn't worth retrying (validation error, target deleted,
//              read-only plan, etc.). The user must intervene.
export const MUTATION_STATUSES = [
  "pending",
  "sending",
  "applied",
  "failed",
  "conflict",
] as const;
export type MutationStatus = (typeof MUTATION_STATUSES)[number];

// One queue entry. `args` is the original action input minus
// `clientOpId` (which is keyed separately); typed loosely here because
// the drain dispatcher narrows per-action.
export type QueuedMutation = {
  clientOpId: string;
  action: QueueableAction;
  args: Record<string, unknown>;
  userId: string;
  workspaceId: string;
  // Some actions target a specific target / plan; we record the id so
  // sync-state UI can render per-row badges without parsing args.
  targetId: string | null;
  planId: string | null;
  status: MutationStatus;
  attempts: number;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
};

// What enqueue() accepts — everything user-supplied. The queue layer
// fills in the bookkeeping fields.
export type EnqueueInput = Omit<
  QueuedMutation,
  "status" | "attempts" | "lastError" | "createdAt" | "updatedAt"
>;
