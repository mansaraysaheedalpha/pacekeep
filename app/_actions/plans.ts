"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import {
  archivePlan,
  createPlan,
  updatePlan,
} from "@/lib/db/queries/plans";
import {
  createPlanSchema,
  updatePlanSchema,
  type CreatePlanInput,
  type UpdatePlanInput,
} from "@/lib/zod-schemas";

export type ActionFieldErrors<K extends string> = Partial<Record<K | "form", string>>;
export type ActionResult<T, K extends string = string> =
  | { ok: true; data: T }
  | { ok: false; fieldErrors: ActionFieldErrors<K> };

function fromZod<K extends string>(error: ZodError): ActionFieldErrors<K> {
  const out: ActionFieldErrors<K> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in out)) {
      (out as Record<string, string>)[key] = issue.message;
    }
  }
  return out;
}

export async function createPlanAction(
  raw: CreatePlanInput,
): Promise<ActionResult<{ id: string }, keyof CreatePlanInput>> {
  const session = await getCurrentSession();
  const parsed = createPlanSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const plan = await createPlan(session.workspaceId, parsed.data);
  revalidatePath("/");
  return { ok: true, data: { id: plan.id } };
}

export async function updatePlanAction(
  raw: UpdatePlanInput,
): Promise<ActionResult<{ id: string }, keyof UpdatePlanInput>> {
  const session = await getCurrentSession();
  const parsed = updatePlanSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const { id, ...patch } = parsed.data;
  const plan = await updatePlan(session.workspaceId, id, patch);
  if (!plan) return { ok: false, fieldErrors: { form: "Plan not found." } };

  revalidatePath("/");
  return { ok: true, data: { id: plan.id } };
}

export async function archivePlanAction(
  id: string,
): Promise<ActionResult<{ id: string }>> {
  const session = await getCurrentSession();
  const ok = await archivePlan(session.workspaceId, id);
  if (!ok) return { ok: false, fieldErrors: { form: "Plan not found." } };

  revalidatePath("/");
  return { ok: true, data: { id } };
}
