import { redirect } from "next/navigation";
import { auth } from "@/auth";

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
export async function getCurrentSession(): Promise<CurrentSession> {
  const session = (await auth()) as
    | (null | {
        userId?: string;
        workspaceId?: string;
        role?: string;
      })
    | undefined;

  if (!session?.userId || !session.workspaceId) {
    redirect("/signin");
  }

  return {
    userId: session.userId,
    workspaceId: session.workspaceId,
    role: (session.role as "admin" | "member") ?? "member",
  };
}

// Same as getCurrentSession but returns null instead of redirecting.
// Useful for layout-level checks or pages that need to render for signed-out users.
export async function getOptionalSession(): Promise<CurrentSession | null> {
  const session = (await auth()) as
    | (null | {
        userId?: string;
        workspaceId?: string;
        role?: string;
      })
    | undefined;

  if (!session?.userId || !session.workspaceId) return null;

  return {
    userId: session.userId,
    workspaceId: session.workspaceId,
    role: (session.role as "admin" | "member") ?? "member",
  };
}
