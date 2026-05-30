import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getTasksForUser } from "@/lib/db/queries/tasks";
import { countUnreadForUser } from "@/lib/db/queries/notifications";
import { MyTasksScreen } from "@/components/my-tasks/my-tasks-screen";
import type { LocalTask } from "@/lib/local/types";

export const metadata: Metadata = { title: "My tasks" };

export default async function MyTasksPage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");

  const [workspace, tasks, unreadCount] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: session.workspaceId },
      select: { name: true },
    }),
    getTasksForUser(session.workspaceId, session.userId),
    countUnreadForUser({
      workspaceId: session.workspaceId,
      userId: session.userId,
    }),
  ]);
  if (!workspace) redirect("/signin");

  // L3: seed shape is LocalTask (the IndexedDB row shape). The hook
  // takes over after first paint. We also pre-pack the parent-target
  // title lookup from the same fetch — no extra round-trip — so the
  // first paint shows the full "in <target>" line without waiting
  // for the local-store hook to read the targets store.
  const initialTasks: LocalTask[] = tasks.map((t) => ({
    id: t.id,
    targetId: t.targetId,
    workspaceId: t.workspaceId,
    title: t.title,
    notes: t.notes,
    status: t.status,
    dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    dueTime: t.dueTime,
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    assignees: t.assignees.map((a) => ({
      userId: a.userId,
      name: a.user.name,
    })),
    createdBy: t.createdBy,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }));

  const initialTargetTitles: Record<string, string> = {};
  // Targets without a team (legacy v1 targets still pinned to a Plan)
  // map to null, which the UI renders as "No team" so the row still
  // reads cleanly. We do not silently drop teamless tasks.
  const initialTargetTeamNames: Record<string, string | null> = {};
  for (const t of tasks) {
    initialTargetTitles[t.targetId] = t.target.title;
    initialTargetTeamNames[t.targetId] = t.target.team?.name ?? null;
  }

  return (
    <MyTasksScreen
      workspaceName={workspace.name}
      initialTasks={initialTasks}
      initialTargetTitles={initialTargetTitles}
      initialTargetTeamNames={initialTargetTeamNames}
      currentUserId={session.userId}
      workspaceId={session.workspaceId}
      unreadCount={unreadCount}
    />
  );
}
