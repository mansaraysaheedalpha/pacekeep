import "server-only";

import { Prisma, type TeamRole } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { Tx } from "@/lib/db/idempotency";

// Team CRUD and team-membership management for the v2 restructure.
//
// Authorisation model (enforced at the server-action layer; this file
// exposes the primitives but does not gate them):
//
//   workspace_admin   — full control over every team in the workspace.
//   team_admin        — manage their own team's name + memberships.
//   team_member       — no team-level mutations.
//
// `assertTeamAdminAccess` below is the shared check used by both
// workspace-admin and team-admin paths.
//
// Tasks and targets that reference a team are NOT cascaded when a team
// is archived (we soft-delete via archived_at). Hard deletes are not
// supported in this chunk; the schema's onDelete: SetNull on
// Target.teamId means a future hard-delete would orphan its targets,
// which is fine but would need a Tombstone entry — left for later.

const teamSelect = {
  id: true,
  workspaceId: true,
  name: true,
  slug: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TeamSelect;

export type TeamRow = Prisma.TeamGetPayload<{ select: typeof teamSelect }>;

const teamMemberSelect = {
  workspaceId: true,
  teamId: true,
  userId: true,
  role: true,
  joinedAt: true,
  user: { select: { id: true, name: true, email: true } },
} satisfies Prisma.TeamMemberSelect;

export type TeamMemberRow = Prisma.TeamMemberGetPayload<{
  select: typeof teamMemberSelect;
}>;

export type TeamWithCounts = TeamRow & {
  memberCount: number;
  targetCount: number;
};

// ─── slug helper ─────────────────────────────────────────────────────

// Lowercase, ASCII-only, hyphen-separated. Strip anything that isn't
// alnum or hyphen, collapse runs of hyphens, trim hyphens off the ends.
// Falls back to "team" when the input is empty after normalisation
// (e.g. an emoji-only name) so we never produce an invalid empty slug.
function baseSlug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{Letter}\p{Number}]+/gu, "-")
    .replace(/[^a-z0-9-]+/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return cleaned.length > 0 ? cleaned : "team";
}

// Find a slug unique within the workspace. Reads existing slugs that
// match `base` or `base-N` and picks the lowest free suffix.
async function nextAvailableSlug(
  tx: Tx,
  workspaceId: string,
  name: string,
): Promise<string> {
  const base = baseSlug(name);
  const taken = await tx.team.findMany({
    where: {
      workspaceId,
      OR: [{ slug: base }, { slug: { startsWith: `${base}-` } }],
    },
    select: { slug: true },
  });
  if (taken.length === 0) return base;
  const used = new Set(taken.map((t) => t.slug));
  if (!used.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
  // 1000 collisions is astonishing; fall back to a random suffix so we
  // never loop forever.
  return `${base}-${Date.now().toString(36)}`;
}

// ─── read ────────────────────────────────────────────────────────────

export type GetTeamsOptions = {
  includeArchived?: boolean;
};

export async function getTeamsForWorkspace(
  workspaceId: string,
  options: GetTeamsOptions = {},
): Promise<TeamWithCounts[]> {
  const rows = await prisma.team.findMany({
    where: {
      workspaceId,
      ...(options.includeArchived ? {} : { archivedAt: null }),
    },
    select: {
      ...teamSelect,
      _count: { select: { members: true, targets: true } },
    },
    orderBy: [{ archivedAt: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(({ _count, ...t }) => ({
    ...t,
    memberCount: _count.members,
    targetCount: _count.targets,
  }));
}

export async function getTeamById(
  workspaceId: string,
  id: string,
): Promise<TeamRow | null> {
  return prisma.team.findFirst({
    where: { id, workspaceId },
    select: teamSelect,
  });
}

export async function getTeamMembers(
  workspaceId: string,
  teamId: string,
): Promise<TeamMemberRow[]> {
  return prisma.teamMember.findMany({
    where: { workspaceId, teamId },
    select: teamMemberSelect,
    orderBy: { joinedAt: "asc" },
  });
}

// ─── access check shared by the action layer ─────────────────────────

export class TeamAccessError extends Error {
  constructor() {
    super("Not authorised to act on this team.");
    this.name = "TeamAccessError";
  }
}

// True iff the actor is a workspace admin OR a team_admin of this
// specific team. The action layer passes `workspaceRole` from the
// session; we only need to consult the DB when they're a workspace
// member rather than admin.
export async function isTeamAdmin(
  tx: Tx,
  params: {
    workspaceId: string;
    teamId: string;
    userId: string;
  },
): Promise<boolean> {
  const row = await tx.teamMember.findUnique({
    where: {
      teamId_userId: { teamId: params.teamId, userId: params.userId },
    },
    select: { role: true, workspaceId: true },
  });
  return Boolean(
    row && row.workspaceId === params.workspaceId && row.role === "team_admin",
  );
}

// ─── create ──────────────────────────────────────────────────────────

export type CreateTeamParams = {
  workspaceId: string;
  userId: string; // becomes the first team_admin
  name: string;
};

export async function createTeamInTx(
  tx: Tx,
  params: CreateTeamParams,
): Promise<TeamRow> {
  const { workspaceId, userId, name } = params;
  const slug = await nextAvailableSlug(tx, workspaceId, name);

  const team = await tx.team.create({
    data: {
      workspaceId,
      name: name.trim(),
      slug,
    },
    select: teamSelect,
  });

  // The creator is automatically enrolled as the team's first admin
  // unless they're somehow not a workspace member (defensive — this
  // shouldn't happen because the action layer pulls from the session).
  const member = await tx.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { userId: true },
  });
  if (member) {
    await tx.teamMember.create({
      data: {
        workspaceId,
        teamId: team.id,
        userId,
        role: "team_admin",
      },
    });
  }

  return team;
}

// ─── update ──────────────────────────────────────────────────────────

export type UpdateTeamParams = {
  workspaceId: string;
  id: string;
  name?: string;
};

export async function updateTeamInTx(
  tx: Tx,
  params: UpdateTeamParams,
): Promise<TeamRow | null> {
  const { workspaceId, id, name } = params;
  const current = await tx.team.findFirst({
    where: { id, workspaceId },
    select: teamSelect,
  });
  if (!current) return null;

  const data: Prisma.TeamUpdateInput = {};
  if (name !== undefined && name.trim() !== current.name) {
    data.name = name.trim();
    // Regenerate the slug only when the rename actually changes the
    // base — keeps stable slugs across cosmetic edits. If the new base
    // matches the current slug's base, keep the existing slug.
    const newBase = baseSlug(name);
    const currentBase = current.slug.replace(/-\d+$/, "");
    if (newBase !== currentBase) {
      data.slug = await nextAvailableSlug(tx, workspaceId, name);
    }
  }
  if (Object.keys(data).length === 0) return current;

  return tx.team.update({
    where: { id },
    data,
    select: teamSelect,
  });
}

// ─── archive ─────────────────────────────────────────────────────────

export type ArchiveTeamParams = {
  workspaceId: string;
  id: string;
};

export async function archiveTeamInTx(
  tx: Tx,
  params: ArchiveTeamParams,
): Promise<TeamRow | null> {
  const { workspaceId, id } = params;
  const current = await tx.team.findFirst({
    where: { id, workspaceId },
    select: teamSelect,
  });
  if (!current) return null;
  if (current.archivedAt) return current; // idempotent

  return tx.team.update({
    where: { id },
    data: { archivedAt: new Date() },
    select: teamSelect,
  });
}

// ─── membership ──────────────────────────────────────────────────────

export type AddTeamMemberParams = {
  workspaceId: string;
  teamId: string;
  userId: string;
  role: TeamRole;
};

export type AddTeamMemberError =
  | "team_not_found"
  | "team_archived"
  | "user_not_in_workspace";

export type AddTeamMemberResult =
  | { ok: true; member: TeamMemberRow }
  | { ok: false; reason: AddTeamMemberError };

export async function addTeamMemberInTx(
  tx: Tx,
  params: AddTeamMemberParams,
): Promise<AddTeamMemberResult> {
  const { workspaceId, teamId, userId, role } = params;

  const team = await tx.team.findFirst({
    where: { id: teamId, workspaceId },
    select: { id: true, archivedAt: true },
  });
  if (!team) return { ok: false, reason: "team_not_found" };
  if (team.archivedAt) return { ok: false, reason: "team_archived" };

  const workspaceMember = await tx.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { userId: true },
  });
  if (!workspaceMember) {
    return { ok: false, reason: "user_not_in_workspace" };
  }

  // Idempotent: if already a member, return the existing row (with
  // current role — we don't silently bump role on re-add). Use upsert
  // with `update: {}` so callers explicitly use updateTeamMemberRole
  // to change role.
  const member = await tx.teamMember.upsert({
    where: { teamId_userId: { teamId, userId } },
    create: { workspaceId, teamId, userId, role },
    update: {},
    select: teamMemberSelect,
  });

  return { ok: true, member };
}

export type RemoveTeamMemberParams = {
  workspaceId: string;
  teamId: string;
  userId: string;
};

export async function removeTeamMemberInTx(
  tx: Tx,
  params: RemoveTeamMemberParams,
): Promise<boolean> {
  const { workspaceId, teamId, userId } = params;
  const result = await tx.teamMember.deleteMany({
    where: { workspaceId, teamId, userId },
  });
  return result.count > 0;
}

export type UpdateTeamMemberRoleParams = {
  workspaceId: string;
  teamId: string;
  userId: string;
  role: TeamRole;
};

export async function updateTeamMemberRoleInTx(
  tx: Tx,
  params: UpdateTeamMemberRoleParams,
): Promise<TeamMemberRow | null> {
  const { workspaceId, teamId, userId, role } = params;
  const current = await tx.teamMember.findUnique({
    where: { teamId_userId: { teamId, userId } },
    select: { workspaceId: true },
  });
  if (!current || current.workspaceId !== workspaceId) return null;

  return tx.teamMember.update({
    where: { teamId_userId: { teamId, userId } },
    data: { role },
    select: teamMemberSelect,
  });
}

// Used by the session/sync layer (future): every team the user belongs
// to within a workspace, with role. Cheap, single indexed query.
export async function getUserTeamMemberships(
  workspaceId: string,
  userId: string,
): Promise<Array<{ teamId: string; role: TeamRole }>> {
  return prisma.teamMember.findMany({
    where: { workspaceId, userId },
    select: { teamId: true, role: true },
  });
}

// Recent active targets attached to this team. Used by the team detail
// screen to render an inline list under the member roster. Ordered by
// most-recently-updated so newly-created or freshly-touched ones bubble
// up. Archived plans' targets still appear here — archive-state at the
// target level is a future concept tied to cadence rollover.
// Now returns the full target shape the team-detail page hands to
// the L3 LocalTarget seed — owner relation included for ownerName.
export async function getTargetsForTeam(
  workspaceId: string,
  teamId: string,
  limit = 5,
) {
  return prisma.target.findMany({
    where: { workspaceId, teamId },
    select: {
      id: true,
      planId: true,
      workspaceId: true,
      teamId: true,
      cadence: true,
      startsOn: true,
      endsOn: true,
      title: true,
      notes: true,
      status: true,
      dueDate: true,
      completedAt: true,
      ownerUserId: true,
      carriedOverFrom: true,
      createdBy: true,
      createdAt: true,
      updatedAt: true,
      owner: { select: { id: true, name: true } },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: limit,
  });
}
