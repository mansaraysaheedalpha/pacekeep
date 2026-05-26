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

// listOrphanedTargets / unassignOrphanedTargets were dropped along
// with Target.ownerUserId (migration 20260526000000). Targets are
// team-owned and don't carry an individual owner, so "ex-member still
// owns this target" is no longer a state that can exist.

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
