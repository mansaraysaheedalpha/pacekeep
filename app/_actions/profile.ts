"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import {
  updateUserEmail,
  updateUserName,
  updateUserPassword,
} from "@/lib/db/queries/profile";
import {
  updateEmailSchema,
  updateNameSchema,
  updatePasswordSchema,
  type UpdateEmailInput,
  type UpdateNameInput,
  type UpdatePasswordInput,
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

export async function updateNameAction(
  raw: UpdateNameInput,
): Promise<ActionResult<{ name: string }, keyof UpdateNameInput>> {
  const session = await getCurrentSession();
  const parsed = updateNameSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const updated = await updateUserName(session.userId, parsed.data.name);
  revalidatePath("/", "layout");
  return { ok: true, data: { name: updated.name } };
}

export async function updateEmailAction(
  raw: UpdateEmailInput,
): Promise<ActionResult<{ email: string }, keyof UpdateEmailInput>> {
  const session = await getCurrentSession();
  const parsed = updateEmailSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await updateUserEmail({
    userId: session.userId,
    email: parsed.data.email,
    currentPassword: parsed.data.currentPassword,
  });
  if (!result.ok) {
    if (result.reason === "wrong_password") {
      return { ok: false, fieldErrors: { currentPassword: "Wrong password." } };
    }
    if (result.reason === "email_in_use") {
      return { ok: false, fieldErrors: { email: "Email already in use." } };
    }
    return { ok: false, fieldErrors: { form: "Could not update email." } };
  }
  revalidatePath("/", "layout");
  return { ok: true, data: { email: result.data.email } };
}

export async function updatePasswordAction(
  raw: UpdatePasswordInput,
): Promise<ActionResult<{ ok: true }, keyof UpdatePasswordInput>> {
  const session = await getCurrentSession();
  const parsed = updatePasswordSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await updateUserPassword({
    userId: session.userId,
    currentPassword: parsed.data.currentPassword,
    newPassword: parsed.data.newPassword,
  });
  if (!result.ok) {
    if (result.reason === "wrong_password") {
      return { ok: false, fieldErrors: { currentPassword: "Wrong password." } };
    }
    return { ok: false, fieldErrors: { form: "Could not update password." } };
  }
  return { ok: true, data: { ok: true } };
}
