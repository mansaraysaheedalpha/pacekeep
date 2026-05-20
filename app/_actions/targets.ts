"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import {
  assignTarget,
  createTarget,
  deleteTarget,
  updateTarget,
  updateTargetStatus,
  type TargetWithRelations,
} from "@/lib/db/queries/targets";
import {
  assignTargetSchema,
  createTargetSchema,
  deleteTargetSchema,
  updateTargetSchema,
  updateTargetStatusSchema,
  type AssignTargetInput,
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

function revalidateTarget(id: string) {
  revalidatePath("/");
  revalidatePath(`/targets/${id}`);
}

export async function createTargetAction(
  raw: CreateTargetInput,
): Promise<ActionResult<TargetWithRelations, keyof CreateTargetInput>> {
  const session = await getCurrentSession();
  const parsed = createTargetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const target = await createTarget({
    workspaceId: session.workspaceId,
    userId: session.userId,
    planId: parsed.data.planId,
    title: parsed.data.title,
    notes: parsed.data.notes ?? null,
    ownerUserId: parsed.data.ownerUserId ?? null,
    dueDate: parsed.data.dueDate ?? null,
  });
  if (!target) {
    return { ok: false, fieldErrors: { form: "Plan not found in this workspace." } };
  }

  revalidateTarget(target.id);
  return { ok: true, data: target };
}

export async function updateTargetAction(
  raw: UpdateTargetInput,
): Promise<ActionResult<TargetWithRelations, keyof UpdateTargetInput>> {
  const session = await getCurrentSession();
  const parsed = updateTargetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const target = await updateTarget({
    workspaceId: session.workspaceId,
    userId: session.userId,
    id: parsed.data.id,
    title: parsed.data.title,
    notes: parsed.data.notes ?? undefined,
    dueDate: parsed.data.dueDate ?? undefined,
  });
  if (!target) return { ok: false, fieldErrors: { form: "Target not found." } };

  revalidateTarget(target.id);
  return { ok: true, data: target };
}

export async function updateTargetStatusAction(
  raw: UpdateTargetStatusInput,
): Promise<ActionResult<TargetWithRelations, keyof UpdateTargetStatusInput>> {
  const session = await getCurrentSession();
  const parsed = updateTargetStatusSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const target = await updateTargetStatus({
    workspaceId: session.workspaceId,
    userId: session.userId,
    id: parsed.data.id,
    status: parsed.data.status,
  });
  if (!target) return { ok: false, fieldErrors: { form: "Target not found." } };

  revalidateTarget(target.id);
  return { ok: true, data: target };
}

export async function assignTargetAction(
  raw: AssignTargetInput,
): Promise<ActionResult<TargetWithRelations, keyof AssignTargetInput>> {
  const session = await getCurrentSession();
  const parsed = assignTargetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const target = await assignTarget({
    workspaceId: session.workspaceId,
    userId: session.userId,
    id: parsed.data.id,
    ownerUserId: parsed.data.ownerUserId,
  });
  if (!target) {
    return {
      ok: false,
      fieldErrors: { form: "Target or owner not found in this workspace." },
    };
  }

  revalidateTarget(target.id);
  return { ok: true, data: target };
}

export async function deleteTargetAction(
  raw: DeleteTargetInput,
): Promise<ActionResult<{ id: string }, keyof DeleteTargetInput>> {
  const session = await getCurrentSession();
  const parsed = deleteTargetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const ok = await deleteTarget({
    workspaceId: session.workspaceId,
    id: parsed.data.id,
  });
  if (!ok) return { ok: false, fieldErrors: { form: "Target not found." } };

  revalidatePath("/");
  return { ok: true, data: { id: parsed.data.id } };
}
