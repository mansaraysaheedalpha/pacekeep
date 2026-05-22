import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentSession } from "@/lib/auth/session";
import { getUserById } from "@/lib/db/queries/profile";
import { getMembershipsForUser } from "@/lib/db/queries/workspaces";
import { countUnreadForUser } from "@/lib/db/queries/notifications";
import { ProfileScreen } from "@/components/profile/profile-screen";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const session = await getCurrentSession();
  const [user, memberships, unreadCount] = await Promise.all([
    getUserById(session.userId),
    getMembershipsForUser(session.userId),
    countUnreadForUser({
      workspaceId: session.workspaceId,
      userId: session.userId,
    }),
  ]);
  if (!user) redirect("/signin");

  return (
    <ProfileScreen
      user={user}
      currentWorkspaceId={session.workspaceId}
      memberships={memberships.map((m) => ({
        workspaceId: m.workspaceId,
        name: m.workspace.name,
        role: m.role as "admin" | "member",
      }))}
      unreadCount={unreadCount}
    />
  );
}
