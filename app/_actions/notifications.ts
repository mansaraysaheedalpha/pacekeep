"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import {
  clearPushSubscription,
  markAllReadForUser,
  markNotificationRead,
  setPushSubscription,
  updatePreferences,
} from "@/lib/db/queries/notifications";
import { withIdempotency } from "@/lib/db/idempotency";
import {
  markNotificationReadSchema,
  pushSubscriptionSchema,
  updatePreferencesSchema,
  type MarkNotificationReadInput,
  type PushSubscriptionInput,
  type UpdatePreferencesInput,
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

function revalidateInbox() {
  revalidatePath("/notifications");
  // The bell badge on these screens is server-rendered with the unread count.
  revalidatePath("/");
  revalidatePath("/plans");
  revalidatePath("/profile");
}

// Accepts an object so the L2 dispatcher can pass clientOpId alongside
// the id. Backward-compatible online callers can just pass {id}; the
// idempotency wrapper is a no-op when clientOpId is absent.
//
// The underlying markNotificationRead is already row-level idempotent
// (it filters WHERE readAt IS NULL), so re-runs are naturally safe.
// withIdempotency still adds value: cached result on replay, no
// duplicate revalidatePath churn.
export async function markNotificationReadAction(
  raw: MarkNotificationReadInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getCurrentSession();
  const parsed = markNotificationReadSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withIdempotency<boolean>(
    {
      userId: session.userId,
      clientOpId: parsed.data.clientOpId,
      action: "markNotificationRead",
    },
    async () => {
      return markNotificationRead({
        notificationId: parsed.data.id,
        userId: session.userId,
      });
    },
  );

  if (!result.cached) revalidateInbox();
  return { ok: true, data: { id: parsed.data.id } };
}

export async function markAllReadAction(): Promise<ActionResult<{ count: number }>> {
  const session = await getCurrentSession();
  const count = await markAllReadForUser({
    workspaceId: session.workspaceId,
    userId: session.userId,
  });
  revalidateInbox();
  return { ok: true, data: { count } };
}

export async function updatePreferencesAction(
  raw: UpdatePreferencesInput,
): Promise<ActionResult<{ ok: true }, keyof UpdatePreferencesInput>> {
  const session = await getCurrentSession();
  const parsed = updatePreferencesSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };
  await updatePreferences(session.userId, parsed.data);
  revalidatePath("/notifications/preferences");
  return { ok: true, data: { ok: true } };
}

export async function subscribePushAction(
  raw: PushSubscriptionInput,
): Promise<ActionResult<{ ok: true }, keyof PushSubscriptionInput>> {
  const session = await getCurrentSession();
  const parsed = pushSubscriptionSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };
  await setPushSubscription(session.userId, parsed.data);
  // Also make sure pushEnabled is true — toggling on implies subscribing.
  await updatePreferences(session.userId, { pushEnabled: true });
  revalidatePath("/notifications/preferences");
  return { ok: true, data: { ok: true } };
}

export async function unsubscribePushAction(): Promise<ActionResult<{ ok: true }>> {
  const session = await getCurrentSession();
  await clearPushSubscription(session.userId);
  await updatePreferences(session.userId, { pushEnabled: false });
  revalidatePath("/notifications/preferences");
  return { ok: true, data: { ok: true } };
}
