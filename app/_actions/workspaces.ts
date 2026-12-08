"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

import { signOut, unstable_update } from "@/auth";
import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import {
  deleteWorkspace,
  getMembershipRole,
  getMembershipsForUser,
  joinWorkspaceByCode,
  updateWorkspaceLocale,
  updateWorkspaceName,
} from "@/lib/db/queries/workspaces";
import { leaveWorkspace } from "@/lib/db/queries/members";
import { generateJoinCode } from "@/lib/join-code";
import { isWorkspaceCurrency } from "@/lib/workspace-currency";
import { baseSlugFromName } from "@/lib/workspace-slug";
import {
  createWorkspaceSchema,
  deleteWorkspaceSchema,
  joinWorkspaceSchema,
  switchWorkspaceSchema,
  updateWorkspaceLocaleSchema,
  updateWorkspaceNameSchema,
  type CreateWorkspaceInput,
  type DeleteWorkspaceInput,
  type JoinWorkspaceInput,
  type SwitchWorkspaceInput,
  type UpdateWorkspaceLocaleInput,
  type UpdateWorkspaceNameInput,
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

// ─── Join another workspace ───────────────────────────────────────────────

export async function joinWorkspaceAction(
  raw: JoinWorkspaceInput,
): Promise<ActionResult<{ workspaceId: string }, "code">> {
  const session = await getCurrentSession();
  const parsed = joinWorkspaceSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await joinWorkspaceByCode({
    userId: session.userId,
    code: parsed.data.code,
  });

  if (!result.ok) {
    const f = result.failure;
    if (f.kind === "code") {
      const map: Record<typeof f.reason, string> = {
        not_found: "Join code not found.",
        expired: "Join code has expired.",
        revoked: "Join code has been revoked.",
        exhausted: "Join code has been used too many times.",
      };
      return { ok: false, fieldErrors: { code: map[f.reason] } };
    }
    return {
      ok: false,
      fieldErrors: { code: "You're already a member of that workspace." },
    };
  }

  // Switch the session to the freshly-joined workspace.
  await unstable_update({ workspaceId: result.workspaceId, role: result.role });
  revalidatePath("/", "layout");
  return { ok: true, data: { workspaceId: result.workspaceId } };
}

// ─── Create another workspace (already-signed-in user) ──────────────────
//
// Mints a brand-new workspace, adds the current user as its first admin,
// and seeds an initial join code — same transaction shape as the
// "Start a new team" sign-up path in app/_actions/auth.ts, just without
// the user-creation half. Switches the session to the new workspace on
// success so the caller lands on /.
//
// Gating: any already-signed-in user can create a new workspace; their
// role in OTHER workspaces is unchanged. The UI gates the "+ New
// workspace" button on "is admin in at least one existing workspace"
// — if you can see the button, you're already an admin somewhere, so
// no separate role check is enforced here.

export async function createWorkspaceAction(
  raw: CreateWorkspaceInput,
): Promise<
  ActionResult<{ workspaceId: string }, "name">
> {
  const session = await getCurrentSession();
  const parsed = createWorkspaceSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const { name } = parsed.data;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Pick a unique slug. Worst case 99 sequential SELECTs; in
      // practice 1. The slug feeds prefixForSlug() so the join code
      // reads as the team's initials ("ACME-XXXX-XXXX").
      const base = baseSlugFromName(name) || "team";
      let slug = base;
      let suffix = 1;
      while (true) {
        const dupe = await tx.workspace.findUnique({
          where: { slug },
          select: { id: true },
        });
        if (!dupe) break;
        suffix += 1;
        slug = `${base}-${suffix}`;
        if (suffix > 99) {
          throw new Error("slug_taken");
        }
      }

      const workspace = await tx.workspace.create({
        data: { name, slug },
      });

      await tx.workspaceMember.create({
        data: {
          userId: session.userId,
          workspaceId: workspace.id,
          role: "admin",
        },
      });

      // First join code so the creator can invite teammates without
      // visiting Settings immediately.
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = generateJoinCode(slug);
        const dupe = await tx.workspaceJoinCode.findUnique({
          where: { code },
          select: { id: true },
        });
        if (dupe) continue;
        await tx.workspaceJoinCode.create({
          data: {
            workspaceId: workspace.id,
            code,
            createdBy: session.userId,
          },
        });
        break;
      }

      return workspace;
    });

    // Switch the session to the newly-created workspace so the next
    // page render is scoped to it.
    await unstable_update({ workspaceId: result.id, role: "admin" });
    revalidatePath("/", "layout");
    return { ok: true, data: { workspaceId: result.id } };
  } catch (err) {
    if (err instanceof Error && err.message === "slug_taken") {
      return {
        ok: false,
        fieldErrors: {
          name: "Couldn't pick a unique slug — try a different name.",
        },
      };
    }
    return {
      ok: false,
      fieldErrors: { form: "Could not create workspace. Please try again." },
    };
  }
}

// ─── Switch workspace ─────────────────────────────────────────────────────

export async function switchWorkspaceAction(
  raw: SwitchWorkspaceInput,
): Promise<ActionResult<{ workspaceId: string; role: "admin" | "member" }>> {
  const session = await getCurrentSession();
  const parsed = switchWorkspaceSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  // Verify the user is actually a member of the target workspace.
  const role = await getMembershipRole(parsed.data.workspaceId, session.userId);
  if (!role) {
    return {
      ok: false,
      fieldErrors: { form: "You are not a member of that workspace." },
    };
  }

  await unstable_update({ workspaceId: parsed.data.workspaceId, role });
  revalidatePath("/", "layout");
  return { ok: true, data: { workspaceId: parsed.data.workspaceId, role } };
}

// ─── Workspace name ───────────────────────────────────────────────────────

export async function updateWorkspaceNameAction(
  raw: UpdateWorkspaceNameInput,
): Promise<ActionResult<{ id: string; name: string }, "name">> {
  const session = await getCurrentSession();
  if (session.role !== "admin") {
    return { ok: false, fieldErrors: { form: "Only admins can rename the workspace." } };
  }
  const parsed = updateWorkspaceNameSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const updated = await updateWorkspaceName(session.workspaceId, parsed.data.name);
  if (!updated) return { ok: false, fieldErrors: { form: "Workspace not found." } };
  revalidatePath("/", "layout");
  return { ok: true, data: { id: updated.id, name: updated.name } };
}

// ─── Workspace locale ────────────────────────────────────────────────────
// Drives the language of LLM-generated content (the weekly team digest's
// summary + suggestions today). Admin-only — same gate as renaming the
// workspace, since it affects every team admin in the workspace.

export async function updateWorkspaceLocaleAction(
  raw: UpdateWorkspaceLocaleInput,
): Promise<ActionResult<{ id: string; locale: string }, "locale">> {
  const session = await getCurrentSession();
  if (session.role !== "admin") {
    return {
      ok: false,
      fieldErrors: { form: "Only admins can change the workspace language." },
    };
  }
  const parsed = updateWorkspaceLocaleSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const updated = await updateWorkspaceLocale(
    session.workspaceId,
    parsed.data.locale,
  );
  if (!updated) return { ok: false, fieldErrors: { form: "Workspace not found." } };
  revalidatePath("/", "layout");
  return { ok: true, data: { id: updated.id, locale: updated.locale } };
}

// ─── Workspace default currency ─────────────────────────────────────────
// Default for new quotes, proposals, invoices and care plans. Admin-only.

export async function updateWorkspaceCurrencyAction(
  currency: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getCurrentSession();
  if (session.role !== "admin") return { ok: false, error: "Only admins can change the default currency." };
  if (!isWorkspaceCurrency(currency)) return { ok: false, error: "Unsupported currency." };
  await prisma.workspace.update({ where: { id: session.workspaceId }, data: { defaultCurrency: currency.toUpperCase() } });
  revalidatePath("/", "layout");
  return { ok: true };
}

// ─── Delete workspace ─────────────────────────────────────────────────────

export async function deleteWorkspaceAction(
  raw: DeleteWorkspaceInput,
): Promise<ActionResult<{ nextWorkspaceId: string | null }, "confirmName">> {
  const session = await getCurrentSession();
  if (session.role !== "admin") {
    return { ok: false, fieldErrors: { form: "Only admins can delete the workspace." } };
  }
  const parsed = deleteWorkspaceSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const ws = await prisma.workspace.findUnique({
    where: { id: session.workspaceId },
    select: { name: true },
  });
  if (!ws) return { ok: false, fieldErrors: { form: "Workspace not found." } };
  if (parsed.data.confirmName.trim() !== ws.name) {
    return {
      ok: false,
      fieldErrors: { confirmName: "Name doesn't match. Type it exactly." },
    };
  }

  // Asset objects live outside Postgres. Keep their metadata until they are removed.
  if (await prisma.marketingAsset.count({ where: { workspaceId: session.workspaceId } })) {
    return { ok: false, fieldErrors: { form: "Remove the workspace’s Marketing assets before deleting it." } };
  }
  await deleteWorkspace(session.workspaceId);

  // Move the user to another workspace they belong to, if any. Otherwise sign out.
  const remaining = await getMembershipsForUser(session.userId);
  if (remaining.length > 0) {
    const next = remaining[0]!;
    await unstable_update({ workspaceId: next.workspaceId, role: next.role });
    revalidatePath("/", "layout");
    return { ok: true, data: { nextWorkspaceId: next.workspaceId } };
  }

  // No workspaces left — sign the user out.
  await signOut({ redirect: false });
  return { ok: true, data: { nextWorkspaceId: null } };
}

// ─── Leave workspace ──────────────────────────────────────────────────────

export async function leaveWorkspaceAction(): Promise<
  ActionResult<{ nextWorkspaceId: string | null }>
> {
  const session = await getCurrentSession();

  const result = await leaveWorkspace({
    workspaceId: session.workspaceId,
    userId: session.userId,
  });
  if (!result.ok) {
    if (result.reason === "last_admin") {
      return {
        ok: false,
        fieldErrors: {
          form: "You're the last admin. Promote someone else or delete the workspace first.",
        },
      };
    }
    return { ok: false, fieldErrors: { form: "Could not leave workspace." } };
  }

  const remaining = await getMembershipsForUser(session.userId);
  if (remaining.length > 0) {
    const next = remaining[0]!;
    await unstable_update({ workspaceId: next.workspaceId, role: next.role });
    revalidatePath("/", "layout");
    return { ok: true, data: { nextWorkspaceId: next.workspaceId } };
  }

  await signOut({ redirect: false });
  return { ok: true, data: { nextWorkspaceId: null } };
}
