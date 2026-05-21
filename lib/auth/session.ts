import { redirect } from "next/navigation";

import { auth, unstable_update } from "@/auth";
import { prisma } from "@/lib/db/prisma";

export type CurrentSession = {
  userId: string;
  workspaceId: string;
  role: "admin" | "member";
};

// getCurrentSession is the single source of truth for "who am I, and which
// workspace am I acting on?" Use this in server components, server actions,
// and route handlers that touch tenant data.
//
// If there is no session, this redirects to /signin — meaning callers can
// safely assume the return value is non-null.
//
// CRITICAL: JWT cookies are stateless, so a session may still point at a
// workspace the user has been removed from (or one that has been deleted).
// We verify the live membership row on every call. If the membership has
// gone:
//   - try to switch to another workspace the user still belongs to, OR
//   - redirect to /signin if there isn't one.
// Either way we never hand back a session pointing at a workspace the user
// no longer has access to. That's the difference between "their UI looks
// empty" and "they can still mutate workspace data without authorization."
export async function getCurrentSession(): Promise<CurrentSession> {
  const verified = await verifyOrFix();
  if (!verified) redirect("/signin");
  return verified;
}

// Same as getCurrentSession but returns null instead of redirecting.
// Useful for layout-level checks or pages that need to render for signed-out users.
export async function getOptionalSession(): Promise<CurrentSession | null> {
  return verifyOrFix();
}

async function verifyOrFix(): Promise<CurrentSession | null> {
  const session = await auth();
  if (!session?.userId || !session.workspaceId) return null;

  // Verify the live membership. Single indexed lookup; ~1ms on Neon.
  const membership = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId: session.workspaceId,
        userId: session.userId,
      },
    },
    select: { role: true },
  });

  if (membership) {
    // Trust the live role over what the JWT claims — admin/member changes
    // shouldn't wait for a session refresh.
    return {
      userId: session.userId,
      workspaceId: session.workspaceId,
      role: membership.role,
    };
  }

  // Membership is gone. Try to land them on any other workspace they belong to.
  const fallback = await prisma.workspaceMember.findFirst({
    where: { userId: session.userId },
    orderBy: { joinedAt: "asc" },
    select: { workspaceId: true, role: true },
  });
  if (!fallback) return null;

  await unstable_update({
    workspaceId: fallback.workspaceId,
    role: fallback.role,
  });
  return {
    userId: session.userId,
    workspaceId: fallback.workspaceId,
    role: fallback.role,
  };
}
