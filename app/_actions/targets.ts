"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import {
  createTargetInTx,
  deleteTargetInTx,
  PlanReadOnlyError,
  updateTargetInTx,
  updateTargetStatusInTx,
  type TargetMutationResult,
  type TargetWithRelations,
} from "@/lib/db/queries/targets";
import { withIdempotency } from "@/lib/db/idempotency";
import { dispatchPushForNotifications } from "@/lib/notifications/push";
import {
  createTargetSchema,
  deleteTargetSchema,
  updateTargetSchema,
  updateTargetStatusSchema,
  type CreateTargetInput,
  type DeleteTargetInput,
  type UpdateTargetInput,
  type UpdateTargetStatusInput,
} from "@/lib/zod-schemas";

type FieldErrors<K extends string> = Partial<Record<K | "form", string>>;
export type ActionResult<T, K extends string = string> =
  | { ok: true; data: T }
  | { ok: false; fieldErrors: FieldErrors<K> };

function fromZod<K extends string>(error: ZodError): FieldErrors<K> {
  const out: FieldErrors<K> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in out)) {
      (out as Record<string, string>)[key] = issue.message;
    }
  }
  return out;
}

function revalidateTarget(id: string, _planId?: string | null) {
  // Plans pages were retired; team-detail and target-detail are the
  // live surfaces. Home shows the team list and re-fetches on its
  // own revalidation.
  revalidatePath("/");
  revalidatePath("/projects");
  revalidatePath(`/targets/${id}`);
}

const READ_ONLY_ERR = "This plan is read-only.";

// Wraps a mutation call to translate PlanReadOnlyError into a clean field
// error rather than crashing the action.
async function withReadOnlyGuard<T>(fn: () => Promise<T>): Promise<
  | { ok: true; value: T }
  | { ok: false; readOnly: true }
> {
  try {
    return { ok: true, value: await fn() };
  } catch (err) {
    if (err instanceof PlanReadOnlyError) {
      return { ok: false, readOnly: true };
    }
    throw err;
  }
}

// Strip notifications before caching idempotent results — replays of a
// queued mutation must never re-fire push.
function stripNotifications(r: TargetMutationResult | null): TargetMutationResult | null {
  if (!r) return r;
  return { target: r.target, notifications: [] };
}

export async function createTargetAction(
  raw: CreateTargetInput,
): Promise<ActionResult<TargetWithRelations, keyof CreateTargetInput>> {
  const session = await getCurrentSession();
  const parsed = createTargetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withReadOnlyGuard(() =>
    withIdempotency(
      {
        userId: session.userId,
        clientOpId: parsed.data.clientOpId,
        action: "createTarget",
      },
      (tx) =>
        createTargetInTx(tx, {
          workspaceId: session.workspaceId,
          userId: session.userId,
          planId: parsed.data.planId ?? null,
          teamId: parsed.data.teamId ?? null,
          cadence: parsed.data.cadence ?? null,
          startsOn: parsed.data.startsOn ?? null,
          endsOn: parsed.data.endsOn ?? null,
          title: parsed.data.title,
          notes: parsed.data.notes ?? null,
        }),
    ),
  );
  if (!result.ok) return { ok: false, fieldErrors: { form: READ_ONLY_ERR } };
  const target = result.value.value;
  if (!target) {
    return {
      ok: false,
      fieldErrors: {
        form: "Team not found or archived in this workspace.",
      },
    };
  }

  revalidateTarget(target.id, target.planId ?? undefined);
  return { ok: true, data: target };
}

export async function updateTargetAction(
  raw: UpdateTargetInput,
): Promise<ActionResult<TargetWithRelations, keyof UpdateTargetInput>> {
  const session = await getCurrentSession();
  const parsed = updateTargetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withReadOnlyGuard(() =>
    withIdempotency(
      {
        userId: session.userId,
        clientOpId: parsed.data.clientOpId,
        action: "updateTarget",
      },
      (tx) =>
        updateTargetInTx(tx, {
          workspaceId: session.workspaceId,
          userId: session.userId,
          id: parsed.data.id,
          title: parsed.data.title,
          notes: parsed.data.notes ?? undefined,
          teamId: parsed.data.teamId,
          cadence: parsed.data.cadence,
          startsOn: parsed.data.startsOn,
          endsOn: parsed.data.endsOn,
        }),
    ),
  );
  if (!result.ok) return { ok: false, fieldErrors: { form: READ_ONLY_ERR } };
  const target = result.value.value;
  if (!target) {
    return {
      ok: false,
      fieldErrors: {
        form: "Project not found, or destination team is invalid or archived.",
      },
    };
  }

  revalidateTarget(target.id, target.planId ?? undefined);
  return { ok: true, data: target };
}

export async function updateTargetStatusAction(
  raw: UpdateTargetStatusInput,
): Promise<ActionResult<TargetWithRelations, keyof UpdateTargetStatusInput>> {
  const session = await getCurrentSession();
  const parsed = updateTargetStatusSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withReadOnlyGuard(() =>
    withIdempotency<TargetMutationResult | null>(
      {
        userId: session.userId,
        clientOpId: parsed.data.clientOpId,
        action: "updateTargetStatus",
        serialize: stripNotifications,
      },
      (tx) =>
        updateTargetStatusInTx(tx, {
          workspaceId: session.workspaceId,
          userId: session.userId,
          id: parsed.data.id,
          status: parsed.data.status,
        }),
    ),
  );
  if (!result.ok) return { ok: false, fieldErrors: { form: READ_ONLY_ERR } };
  if (!result.value.value) return { ok: false, fieldErrors: { form: "Project not found." } };

  const { target, notifications } = result.value.value;
  revalidateTarget(target.id, target.planId);
  // Only first apply dispatches push — replays return the cached (stripped) row.
  if (!result.value.cached) {
    void dispatchPushForNotifications(notifications);
  }
  return { ok: true, data: target };
}

// assignTargetAction was dropped along with Target.ownerUserId. Tasks
// still have assignTaskAction for sub-target accountability.

export async function deleteTargetAction(
  raw: DeleteTargetInput,
): Promise<ActionResult<{ id: string }, keyof DeleteTargetInput>> {
  const session = await getCurrentSession();
  const parsed = deleteTargetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withReadOnlyGuard(() =>
    withIdempotency<boolean>(
      {
        userId: session.userId,
        clientOpId: parsed.data.clientOpId,
        action: "deleteTarget",
      },
      (tx) =>
        deleteTargetInTx(tx, {
          workspaceId: session.workspaceId,
          id: parsed.data.id,
        }),
    ),
  );
  if (!result.ok) return { ok: false, fieldErrors: { form: READ_ONLY_ERR } };
  if (!result.value.value) {
    return { ok: false, fieldErrors: { form: "Project not found." } };
  }

  revalidatePath("/");
  revalidatePath("/projects");
  return { ok: true, data: { id: parsed.data.id } };
}
