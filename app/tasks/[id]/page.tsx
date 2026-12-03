import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getTaskActivity, getTaskById } from "@/lib/db/queries/tasks";
import { getWorkspaceMembers } from "@/lib/db/queries/targets";
import { canManageAllTasksOnTarget } from "@/lib/tasks/can-manage";
import { TaskDetailScreen } from "@/components/task-detail/task-detail-screen";
import type { LocalTask } from "@/lib/local/types";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const session = await getOptionalSession();
  if (!session) return { title: "Task" };
  const { id } = await params;
  const task = await getTaskById(session.workspaceId, id);
  if (!task) return { title: "Task" };
  const t = task.title.length > 50 ? `${task.title.slice(0, 47)}…` : task.title;
  return { title: t };
}

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");

  const { id } = await params;

  // workspaceId-scoped lookup — a task id from another tenant returns
  // null and we 404 rather than leaking existence.
  const task = await getTaskById(session.workspaceId, id);
  if (!task) notFound();

  // Pull parent target (for the "in <target> · <team>" subtitle) and
  // the workspace member roster (for the assignees picker) alongside
  // activity. One round-trip per concern, all parallel.
  const [parent, activity, members] = await Promise.all([
    prisma.target.findFirst({
      where: { id: task.targetId, workspaceId: session.workspaceId },
      select: {
        id: true,
        title: true,
        team: { select: { id: true, name: true } },
      },
    }),
    getTaskActivity(session.workspaceId, id),
    getWorkspaceMembers(session.workspaceId),
  ]);
  if (!parent) notFound();
  const canManageAllTasks = await canManageAllTasksOnTarget(
    session,
    parent.team?.id ?? null,
  );

  // Seed shape mirrors LocalTask exactly so the L3 hook on the client
  // can take over after first paint with no translation.
  const initialTask: LocalTask = {
    id: task.id,
    targetId: task.targetId,
    workspaceId: task.workspaceId,
    title: task.title,
    notes: task.notes,
    status: task.status,
    dueDate: task.dueDate ? task.dueDate.toISOString() : null,
    dueTime: task.dueTime,
    completedAt: task.completedAt ? task.completedAt.toISOString() : null,
    assignees: task.assignees.map((a) => ({
      userId: a.userId,
      name: a.user.name,
    })),
    createdBy: task.createdBy,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };

  return (
    <TaskDetailScreen
      initialTask={initialTask}
      parentTarget={{
        id: parent.id,
        title: parent.title,
        teamName: parent.team?.name ?? null,
      }}
      members={members.map((m) => ({
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
      }))}
      activity={activity.map((row) => ({
        id: row.id,
        action: row.action,
        userId: row.userId,
        userName: row.user?.name ?? null,
        createdAt: row.createdAt.toISOString(),
        payload:
          row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
            ? (row.payload as Record<string, unknown>)
            : null,
      }))}
      currentUserId={session.userId}
      workspaceId={session.workspaceId}
      canManageAllTasks={canManageAllTasks}
    />
  );
}
