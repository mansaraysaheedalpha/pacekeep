"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import { withIdempotency } from "@/lib/db/idempotency";
import {
  addTeamMemberInTx,
  archiveTeamInTx,
  createTeamInTx,
  isTeamAdmin,
  removeTeamMemberInTx,
  updateTeamInTx,
  updateTeamMemberRoleInTx,
  type AddTeamMemberResult,
  type TeamMemberRow,
  type TeamRow,
} from "@/lib/db/queries/teams";
import {
  addTeamMemberSchema,
  archiveTeamSchema,
  createTeamSchema,
  removeTeamMemberSchema,
  updateTeamMemberRoleSchema,
  updateTeamSchema,
  type AddTeamMemberInput,
  type ArchiveTeamInput,
  type CreateTeamInput,
  type RemoveTeamMemberInput,
  type UpdateTeamMemberRoleInput,
  type UpdateTeamInput,
} from "@/lib/zod-schemas";

// Server actions for the new Team entity.
//
// Authorisation summary:
//   createTeam              workspace_admin only
//   updateTeam              workspace_admin OR team_admin of that team
//   archiveTeam             workspace_admin only
//   addTeamMember           workspace_admin OR team_admin of that team
//   removeTeamMember        workspace_admin OR team_admin of that team
//   updateTeamMemberRole    workspace_admin OR team_admin of that team
//
// All actions accept clientOpId so they ride the L2 offline queue with
// the same predicted-apply + idempotency contract as targets/tasks.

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

function revalidateTeams() {
  revalidatePath("/settings");
  revalidatePath("/");
  revalidatePath("/projects");
  revalidatePath("/plans");
}

// ─── createTeam (workspace_admin only) ───────────────────────────────

export async function createTeamAction(
  raw: CreateTeamInput,
): Promise<ActionResult<TeamRow, keyof CreateTeamInput>> {
  const session = await getCurrentSession();
  if (session.role !== "admin") {
    return {
      ok: false,
      fieldErrors: { form: "Only workspace admins can create teams." },
    };
  }
  const parsed = createTeamSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withIdempotency(
    {
      userId: session.userId,
      clientOpId: parsed.data.clientOpId,
      action: "createTeam",
    },
    (tx) =>
      createTeamInTx(tx, {
        workspaceId: session.workspaceId,
        userId: session.userId,
        name: parsed.data.name,
      }),
  );

  revalidateTeams();
  return { ok: true, data: result.value };
}

// ─── updateTeam (workspace_admin OR team_admin of this team) ─────────

export async function updateTeamAction(
  raw: UpdateTeamInput,
): Promise<ActionResult<TeamRow, keyof UpdateTeamInput>> {
  const session = await getCurrentSession();
  const parsed = updateTeamSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withIdempotency<TeamRow | null>(
    {
      userId: session.userId,
      clientOpId: parsed.data.clientOpId,
      action: "updateTeam",
    },
    async (tx) => {
      if (session.role !== "admin") {
        const allowed = await isTeamAdmin(tx, {
          workspaceId: session.workspaceId,
          teamId: parsed.data.id,
          userId: session.userId,
        });
        if (!allowed) return null;
      }
      return updateTeamInTx(tx, {
        workspaceId: session.workspaceId,
        id: parsed.data.id,
        name: parsed.data.name,
      });
    },
  );

  if (!result.value) {
    return {
      ok: false,
      fieldErrors: {
        form: "Team not found, or you don't have permission to rename it.",
      },
    };
  }

  revalidateTeams();
  return { ok: true, data: result.value };
}

// ─── archiveTeam (workspace_admin only) ──────────────────────────────

export async function archiveTeamAction(
  raw: ArchiveTeamInput,
): Promise<ActionResult<TeamRow, keyof ArchiveTeamInput>> {
  const session = await getCurrentSession();
  if (session.role !== "admin") {
    return {
      ok: false,
      fieldErrors: { form: "Only workspace admins can archive teams." },
    };
  }
  const parsed = archiveTeamSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withIdempotency<TeamRow | null>(
    {
      userId: session.userId,
      clientOpId: parsed.data.clientOpId,
      action: "archiveTeam",
    },
    (tx) =>
      archiveTeamInTx(tx, {
        workspaceId: session.workspaceId,
        id: parsed.data.id,
      }),
  );

  if (!result.value) return { ok: false, fieldErrors: { form: "Team not found." } };

  revalidateTeams();
  return { ok: true, data: result.value };
}

// ─── addTeamMember (workspace_admin OR team_admin of this team) ──────

const ADD_MEMBER_MESSAGE: Record<
  Extract<AddTeamMemberResult, { ok: false }>["reason"],
  string
> = {
  team_not_found: "Team not found.",
  team_archived: "Team is archived — unarchive it before adding members.",
  user_not_in_workspace: "That user isn't a member of this workspace.",
};

export async function addTeamMemberAction(
  raw: AddTeamMemberInput,
): Promise<ActionResult<TeamMemberRow, keyof AddTeamMemberInput>> {
  const session = await getCurrentSession();
  const parsed = addTeamMemberSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withIdempotency<
    AddTeamMemberResult | { ok: false; reason: "forbidden" }
  >(
    {
      userId: session.userId,
      clientOpId: parsed.data.clientOpId,
      action: "addTeamMember",
    },
    async (tx) => {
      if (session.role !== "admin") {
        const allowed = await isTeamAdmin(tx, {
          workspaceId: session.workspaceId,
          teamId: parsed.data.teamId,
          userId: session.userId,
        });
        if (!allowed) return { ok: false, reason: "forbidden" } as const;
      }
      return addTeamMemberInTx(tx, {
        workspaceId: session.workspaceId,
        teamId: parsed.data.teamId,
        userId: parsed.data.userId,
        role: parsed.data.role,
      });
    },
  );

  if (!result.value.ok) {
    if (result.value.reason === "forbidden") {
      return {
        ok: false,
        fieldErrors: {
          form: "You don't have permission to add members to this team.",
        },
      };
    }
    return {
      ok: false,
      fieldErrors: { form: ADD_MEMBER_MESSAGE[result.value.reason] },
    };
  }

  revalidateTeams();
  return { ok: true, data: result.value.member };
}

// ─── removeTeamMember (workspace_admin OR team_admin of this team) ───

export async function removeTeamMemberAction(
  raw: RemoveTeamMemberInput,
): Promise<ActionResult<{ teamId: string; userId: string }, keyof RemoveTeamMemberInput>> {
  const session = await getCurrentSession();
  const parsed = removeTeamMemberSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withIdempotency<
    { ok: true } | { ok: false; reason: "forbidden" | "not_member" }
  >(
    {
      userId: session.userId,
      clientOpId: parsed.data.clientOpId,
      action: "removeTeamMember",
    },
    async (tx) => {
      if (session.role !== "admin") {
        const allowed = await isTeamAdmin(tx, {
          workspaceId: session.workspaceId,
          teamId: parsed.data.teamId,
          userId: session.userId,
        });
        if (!allowed) return { ok: false, reason: "forbidden" } as const;
      }
      const removed = await removeTeamMemberInTx(tx, {
        workspaceId: session.workspaceId,
        teamId: parsed.data.teamId,
        userId: parsed.data.userId,
      });
      if (!removed) return { ok: false, reason: "not_member" } as const;
      return { ok: true } as const;
    },
  );

  if (!result.value.ok) {
    const map = {
      forbidden: "You don't have permission to remove members from this team.",
      not_member: "That user isn't a member of this team.",
    } as const;
    return { ok: false, fieldErrors: { form: map[result.value.reason] } };
  }

  revalidateTeams();
  return {
    ok: true,
    data: { teamId: parsed.data.teamId, userId: parsed.data.userId },
  };
}

// ─── updateTeamMemberRole (workspace_admin OR team_admin of this team)

export async function updateTeamMemberRoleAction(
  raw: UpdateTeamMemberRoleInput,
): Promise<
  ActionResult<TeamMemberRow, keyof UpdateTeamMemberRoleInput>
> {
  const session = await getCurrentSession();
  const parsed = updateTeamMemberRoleSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withIdempotency<
    TeamMemberRow | { forbidden: true } | null
  >(
    {
      userId: session.userId,
      clientOpId: parsed.data.clientOpId,
      action: "updateTeamMemberRole",
    },
    async (tx) => {
      if (session.role !== "admin") {
        const allowed = await isTeamAdmin(tx, {
          workspaceId: session.workspaceId,
          teamId: parsed.data.teamId,
          userId: session.userId,
        });
        if (!allowed) return { forbidden: true } as const;
      }
      return updateTeamMemberRoleInTx(tx, {
        workspaceId: session.workspaceId,
        teamId: parsed.data.teamId,
        userId: parsed.data.userId,
        role: parsed.data.role,
      });
    },
  );

  if (result.value && typeof result.value === "object" && "forbidden" in result.value) {
    return {
      ok: false,
      fieldErrors: {
        form: "You don't have permission to change roles in this team.",
      },
    };
  }
  if (!result.value) {
    return { ok: false, fieldErrors: { form: "That user isn't a member of this team." } };
  }

  revalidateTeams();
  return { ok: true, data: result.value };
}
