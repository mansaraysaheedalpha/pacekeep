import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

// L2 mutation-replay protection.
//
// The client (Slab 2+) mints a UUID per mutation and includes it as
// `clientOpId`. We do two things inside ONE transaction:
//
//   1. Try to read the applied_mutations row for (clientOpId, userId).
//      If found, return the cached `result` verbatim — the original op
//      already committed; the client is just retrying because they
//      didn't get our reply or because their queue is draining.
//   2. Otherwise, run `fn(tx)`. On success, write the applied_mutations
//      row with the result, in the SAME transaction. Either both
//      commit, or neither does. That closes the "what if the server
//      crashes between the mutation commit and the idempotency-row
//      commit" race window.
//
// Because the result is cached, the cached form must be JSON-serialisable.
// Our actions all return discriminated-union plain objects — fine.

export type Tx = Prisma.TransactionClient;

export class IdempotencyMismatch extends Error {
  constructor(public expected: string, public actual: string) {
    super(
      `Idempotency mismatch: clientOpId reuses an entry recorded for action '${actual}', not '${expected}'`,
    );
    this.name = "IdempotencyMismatch";
  }
}

export type IdempotencyOutcome<T> = {
  value: T;
  // true when the row was already in applied_mutations — the caller MUST
  // skip any side effects that already happened on first apply (push
  // dispatch, cache invalidations, etc.).
  cached: boolean;
};

// Run `fn` exactly once per (userId, clientOpId). If `clientOpId` is null
// (no offline-queue support on this surface yet), just run `fn` in a
// fresh transaction without recording anything — the caller opts into
// idempotency by passing a non-null id.
//
// `action` is a short stable label ("updateTargetStatus" etc.). On replay
// we verify it matches what's recorded — defends against a buggy client
// reusing the same UUID for two different ops.
//
// `serialize` lets the caller strip non-cacheable parts of the result
// before it's stored. Default is "store the whole result". Notification
// fan-out, for example, replaces the notifications array with []
// because replays must not re-fire push.
export async function withIdempotency<T>(
  params: {
    userId: string;
    clientOpId: string | null | undefined;
    action: string;
    serialize?: (value: T) => unknown;
  },
  fn: (tx: Tx) => Promise<T>,
): Promise<IdempotencyOutcome<T>> {
  const { userId, clientOpId, action, serialize } = params;

  if (!clientOpId) {
    const value = await prisma.$transaction(fn);
    return { value, cached: false };
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.appliedMutation.findUnique({
      where: { clientOpId_userId: { clientOpId, userId } },
      select: { action: true, result: true },
    });
    if (existing) {
      if (existing.action !== action) {
        throw new IdempotencyMismatch(action, existing.action);
      }
      // Cached. The `result` is stored as JSON; the runtime shape is
      // whatever the caller cached. Trust the call site's type.
      return { value: existing.result as T, cached: true };
    }

    const value = await fn(tx);
    const stored = serialize ? serialize(value) : value;

    try {
      await tx.appliedMutation.create({
        data: {
          clientOpId,
          userId,
          action,
          result: (stored ?? null) as Prisma.InputJsonValue,
        },
      });
    } catch (err) {
      // P2002 here means another concurrent request for the same op id
      // beat us to the insert. Re-throw so the outer transaction aborts;
      // the client's next retry will hit the cached row.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        throw err;
      }
      throw err;
    }

    return { value, cached: false };
  });
}
