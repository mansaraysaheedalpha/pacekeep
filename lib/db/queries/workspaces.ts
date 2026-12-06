import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { validateJoinCode, type JoinCodeFailure } from "@/lib/join-code";

// "What workspaces does this user belong to, with role and quick stats?"
// Powers the workspace switcher and the Profile screen.
export async function getMembershipsForUser(userId: string) {
  const rows = await prisma.workspaceMember.findMany({
    where: { userId },
    include: {
      workspace: {
        select: { id: true, name: true, slug: true },
      },
    },
    orderBy: { joinedAt: "asc" },
  });
  return rows.map((m) => ({
    workspaceId: m.workspaceId,
    role: m.role,
    joinedAt: m.joinedAt,
    workspace: m.workspace,
  }));
}

export async function getWorkspaceById(workspaceId: string) {
  return prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, name: true, slug: true, locale: true, defaultCurrency: true },
  });
}

// Counts used by the delete-workspace confirm sheet.
export async function getWorkspaceCounts(workspaceId: string) {
  const [plans, targets, codes, members] = await Promise.all([
    prisma.plan.count({ where: { workspaceId } }),
    prisma.target.count({ where: { workspaceId } }),
    prisma.workspaceJoinCode.count({ where: { workspaceId } }),
    prisma.workspaceMember.count({ where: { workspaceId } }),
  ]);
  return { plans, targets, codes, members };
}

export async function updateWorkspaceName(workspaceId: string, name: string) {
  // updateMany so we can scope by workspaceId — symmetrical with other helpers.
  const r = await prisma.workspace.updateMany({
    where: { id: workspaceId },
    data: { name },
  });
  if (r.count === 0) return null;
  return prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, name: true, slug: true, locale: true },
  });
}

export async function updateWorkspaceLocale(
  workspaceId: string,
  locale: string,
) {
  const r = await prisma.workspace.updateMany({
    where: { id: workspaceId },
    data: { locale },
  });
  if (r.count === 0) return null;
  return prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, name: true, slug: true, locale: true },
  });
}

export async function deleteWorkspace(workspaceId: string): Promise<boolean> {
  // Schema cascade handles plans, targets, target_activity, join codes,
  // workspace_members. Tolerate already-deleted (another admin raced us).
  try {
    await prisma.workspace.delete({ where: { id: workspaceId } });
    return true;
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2025"
    ) {
      return false;
    }
    throw err;
  }
}

// joinWorkspaceByCode runs the same atomic claim as sign-up, then enrolls the
// already-authenticated user. Returns the joined workspaceId on success.
export type JoinFailure =
  | { kind: "code"; reason: JoinCodeFailure }
  | { kind: "already_member"; workspaceId: string };

export async function joinWorkspaceByCode(params: {
  userId: string;
  code: string;
}): Promise<
  | { ok: true; workspaceId: string; role: "admin" | "member" }
  | { ok: false; failure: JoinFailure }
> {
  const { userId, code } = params;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const row = await tx.workspaceJoinCode.findUnique({ where: { code } });
      const check = validateJoinCode(row);
      if (!check.ok) {
        throw new JoinError({ kind: "code", reason: check.reason });
      }
      const codeRow = row!;

      const existing = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: codeRow.workspaceId,
            userId,
          },
        },
      });
      if (existing) {
        throw new JoinError({
          kind: "already_member",
          workspaceId: codeRow.workspaceId,
        });
      }

      // Atomic uses-claim (mirrors signup): omit the `uses` predicate when
      // maxUses is null — Postgres INT4 cannot bind JS sentinel values.
      const claim = await tx.workspaceJoinCode.updateMany({
        where: {
          id: codeRow.id,
          revokedAt: null,
          ...(codeRow.maxUses !== null
            ? { uses: { lt: codeRow.maxUses } }
            : {}),
          ...(codeRow.expiresAt ? { expiresAt: { gt: new Date() } } : {}),
        },
        data: { uses: { increment: 1 } },
      });
      if (claim.count !== 1) {
        throw new JoinError({ kind: "code", reason: "exhausted" });
      }

      // First member of a workspace becomes admin (mirrors signup). Avoids
      // the no-admin-ever chicken-and-egg.
      const existingMembers = await tx.workspaceMember.count({
        where: { workspaceId: codeRow.workspaceId },
      });
      const role = existingMembers === 0 ? ("admin" as const) : ("member" as const);

      await tx.workspaceMember.create({
        data: {
          workspaceId: codeRow.workspaceId,
          userId,
          role,
        },
      });

      return { workspaceId: codeRow.workspaceId, role };
    });

    return { ok: true, workspaceId: result.workspaceId, role: result.role };
  } catch (err) {
    if (err instanceof JoinError) {
      return { ok: false, failure: err.failure };
    }
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      // Unique-violation race — treat as "already a member".
      return {
        ok: false,
        failure: { kind: "already_member", workspaceId: "" },
      };
    }
    throw err;
  }
}

class JoinError extends Error {
  failure: JoinFailure;
  constructor(failure: JoinFailure) {
    super("join failed");
    this.failure = failure;
  }
}

// Verifies the user is a member, returns the role. Returns null otherwise.
export async function getMembershipRole(workspaceId: string, userId: string) {
  const row = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true },
  });
  return row?.role ?? null;
}
