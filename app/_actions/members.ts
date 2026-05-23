"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import {
  removeMember,
  unassignOrphanedTargets,
  updateMemberRole,
} from "@/lib/db/queries/members";
import {
  removeMemberSchema,
  updateMemberRoleSchema,
  type RemoveMemberInput,
  type UpdateMemberRoleInput,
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

export async function updateMemberRoleAction(
  raw: UpdateMemberRoleInput,
): Promise<ActionResult<{ userId: string; role: "admin" | "member" }>> {
  const session = await getCurrentSession();
  if (session.role !== "admin") {
    return { ok: false, fieldErrors: { form: "Only admins can change roles." } };
  }
  const parsed = updateMemberRoleSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await updateMemberRole({
    workspaceId: session.workspaceId,
    actingUserId: session.userId,
    targetUserId: parsed.data.userId,
    nextRole: parsed.data.role,
  });
  if (!result.ok) {
    const map: Record<typeof result.reason, string> = {
      not_member: "That user isn't a member of this workspace.",
      last_admin: "You can't demote the last admin.",
      cannot_demote_self_if_last_admin:
        "You're the last admin. Promote someone else first.",
      cannot_remove_self: "You can't change your own role this way.",
    };
    return { ok: false, fieldErrors: { form: map[result.reason] } };
  }
  revalidatePath("/settings");
  return {
    ok: true,
    data: { userId: parsed.data.userId, role: parsed.data.role },
  };
}

export async function removeMemberAction(
  raw: RemoveMemberInput,
): Promise<ActionResult<{ userId: string }>> {
  const session = await getCurrentSession();
  if (session.role !== "admin") {
    return { ok: false, fieldErrors: { form: "Only admins can remove members." } };
  }
  const parsed = removeMemberSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await removeMember({
    workspaceId: session.workspaceId,
    actingUserId: session.userId,
    targetUserId: parsed.data.userId,
  });
  if (!result.ok) {
    const map: Record<typeof result.reason, string> = {
      not_member: "That user isn't a member of this workspace.",
      last_admin: "You can't remove the last admin.",
      cannot_remove_self: "You can't remove yourself. Use Leave workspace instead.",
      cannot_demote_self_if_last_admin: "You're the last admin.",
    };
    return { ok: false, fieldErrors: { form: map[result.reason] } };
  }
  revalidatePath("/settings");
  return { ok: true, data: { userId: parsed.data.userId } };
}

// Admin-only. Bulk-unassign every target in the current workspace whose
// owner is no longer a member. Surfaces via the OrphanedTargetsBanner
// in Settings.
export async function unassignOrphanedTargetsAction(): Promise<
  ActionResult<{ count: number }>
> {
  const session = await getCurrentSession();
  if (session.role !== "admin") {
    return {
      ok: false,
      fieldErrors: { form: "Only admins can clean up orphaned targets." },
    };
  }
  const count = await unassignOrphanedTargets(session.workspaceId);
  revalidatePath("/settings");
  revalidatePath("/");
  revalidatePath("/plans");
  return { ok: true, data: { count } };
}
