import "server-only";

import { WorkspaceRole } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

export type WorkspaceMemberRow = {
  userId: string;
  role: WorkspaceRole;
  joinedAt: Date;
  name: string;
  email: string;
};

export async function listMembers(workspaceId: string): Promise<WorkspaceMemberRow[]> {
  const rows = await prisma.workspaceMember.findMany({
    where: { workspaceId },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
  });
  return rows.map((r) => ({
    userId: r.userId,
    role: r.role,
    joinedAt: r.joinedAt,
    name: r.user.name,
    email: r.user.email,
  }));
}

// Targets in `workspaceId` whose owner_user_id points at someone who is
// no longer a member of this workspace. Happens when a member is
// removed or leaves while still owning targets — the cron skips
// notifying them (good) but admins had no UI to see or fix the orphans.
//
// Returns target rows + the ex-owner's name (for the banner copy).
export type OrphanedTargetRow = {
  id: string;
  title: string;
  // Nullable as of the v2 write path — orphaned v2 targets have no
  // plan, just a team + cadence. UI renders accordingly.
  planId: string | null;
  ownerUserId: string;
  ownerName: string | null;
};

export async function listOrphanedTargets(
  workspaceId: string,
): Promise<OrphanedTargetRow[]> {
  // Two-step: get all owned targets in this workspace, then subtract
  // those whose owner is still a member. Prisma doesn't have a clean
  // NOT-IN-RELATION filter; the two queries are cheap at our scale.
  const targets = await prisma.target.findMany({
    where: {
      workspaceId,
      ownerUserId: { not: null },
    },
    select: {
      id: true,
      title: true,
      planId: true,
      ownerUserId: true,
      owner: { select: { name: true } },
    },
  });
  if (targets.length === 0) return [];

  const ownerIds = Array.from(
    new Set(targets.map((t) => t.ownerUserId).filter((id): id is string => !!id)),
  );

  const memberRows = await prisma.workspaceMember.findMany({
    where: { workspaceId, userId: { in: ownerIds } },
    select: { userId: true },
  });
  const stillMember = new Set(memberRows.map((m) => m.userId));

  return targets
    .filter((t) => t.ownerUserId && !stillMember.has(t.ownerUserId))
    .map((t) => ({
      id: t.id,
      title: t.title,
      planId: t.planId,
      ownerUserId: t.ownerUserId as string,
      ownerName: t.owner?.name ?? null,
    }));
}

// Bulk-unassign every orphaned target in this workspace. Returns the
// count for the UI's toast.
export async function unassignOrphanedTargets(
  workspaceId: string,
): Promise<number> {
  const orphans = await listOrphanedTargets(workspaceId);
  if (orphans.length === 0) return 0;
  await prisma.target.updateMany({
    where: { id: { in: orphans.map((o) => o.id) }, workspaceId },
    data: { ownerUserId: null },
  });
  // Write an activity row per target so the history records the
  // automatic-style unassign. Best-effort; we don't fail the action
  // if the activity writes fail.
  try {
    await prisma.targetActivity.createMany({
      data: orphans.map((o) => ({
        workspaceId,
        targetId: o.id,
        userId: null,
        action: "assigned" as const,
        payload: {
          from: o.ownerUserId,
          to: null,
          toName: null,
          reason: "ex_member_cleanup",
        },
      })),
    });
  } catch (_err) {
    // ignore — the target rows are updated; activity is decoration.
  }
  return orphans.length;
}

async function countAdmins(
  workspaceId: string,
  tx: typeof prisma | Parameters<Parameters<typeof prisma.$transaction>[0]>[0] = prisma,
): Promise<number> {
  return tx.workspaceMember.count({
    where: { workspaceId, role: WorkspaceRole.admin },
  });
}

export type MemberMutationFailure =
  | "not_member"
  | "last_admin"
  | "cannot_demote_self_if_last_admin"
  | "cannot_remove_self";

export async function updateMemberRole(params: {
  workspaceId: string;
  actingUserId: string;
  targetUserId: string;
  nextRole: WorkspaceRole;
}): Promise<{ ok: true } | { ok: false; reason: MemberMutationFailure }> {
  const { workspaceId, actingUserId, targetUserId, nextRole } = params;

  return prisma.$transaction(async (tx) => {
    const target = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
      select: { role: true },
    });
    if (!target) return { ok: false as const, reason: "not_member" as const };

    if (target.role === nextRole) return { ok: true as const };

    // Demoting self to member is forbidden if this would leave 0 admins.
    if (
      actingUserId === targetUserId &&
      target.role === WorkspaceRole.admin &&
      nextRole === WorkspaceRole.member
    ) {
      const admins = await countAdmins(workspaceId, tx);
      if (admins <= 1) {
        return {
          ok: false as const,
          reason: "cannot_demote_self_if_last_admin" as const,
        };
      }
    }

    await tx.workspaceMember.update({
      where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
      data: { role: nextRole },
    });
    return { ok: true as const };
  });
}

export async function removeMember(params: {
  workspaceId: string;
  actingUserId: string;
  targetUserId: string;
}): Promise<{ ok: true } | { ok: false; reason: MemberMutationFailure }> {
  const { workspaceId, actingUserId, targetUserId } = params;

  return prisma.$transaction(async (tx) => {
    if (actingUserId === targetUserId) {
      return { ok: false as const, reason: "cannot_remove_self" as const };
    }
    const target = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
      select: { role: true },
    });
    if (!target) return { ok: false as const, reason: "not_member" as const };

    if (target.role === WorkspaceRole.admin) {
      const admins = await countAdmins(workspaceId, tx);
      if (admins <= 1) return { ok: false as const, reason: "last_admin" as const };
    }

    await tx.workspaceMember.delete({
      where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
    });
    await tx.tombstone.upsert({
      where: {
        workspaceId_entityType_entityId: {
          workspaceId,
          entityType: "member",
          entityId: targetUserId,
        },
      },
      create: { workspaceId, entityType: "member", entityId: targetUserId },
      update: { deletedAt: new Date() },
    });
    return { ok: true as const };
  });
}

// leaveWorkspace = removing yourself, with last-admin protection.
export async function leaveWorkspace(params: {
  workspaceId: string;
  userId: string;
}): Promise<{ ok: true } | { ok: false; reason: "last_admin" | "not_member" }> {
  const { workspaceId, userId } = params;

  return prisma.$transaction(async (tx) => {
    const me = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { role: true },
    });
    if (!me) return { ok: false as const, reason: "not_member" as const };

    if (me.role === WorkspaceRole.admin) {
      const admins = await countAdmins(workspaceId, tx);
      if (admins <= 1) return { ok: false as const, reason: "last_admin" as const };
    }

    await tx.workspaceMember.delete({
      where: { workspaceId_userId: { workspaceId, userId } },
    });
    await tx.tombstone.upsert({
      where: {
        workspaceId_entityType_entityId: {
          workspaceId,
          entityType: "member",
          entityId: userId,
        },
      },
      create: { workspaceId, entityType: "member", entityId: userId },
      update: { deletedAt: new Date() },
    });
    return { ok: true as const };
  });
}
