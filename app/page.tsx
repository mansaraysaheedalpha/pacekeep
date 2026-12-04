import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { countUnreadForUser } from "@/lib/db/queries/notifications";
import { todayUtc } from "@/lib/date";
import { getTodayData } from "@/lib/db/queries/today";
import { TodayScreen } from "@/components/home/today-screen";

export const metadata: Metadata = { title: "Today" };

// Entry point: the Today screen — what needs my attention across every
// tool, announcements, the company view for admins, and the two tools.
// The projects home itself lives at /projects.
export default async function HomePage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const ws = session.workspaceId;
  const today = todayUtc();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));

  const [today_, workspace, user, unreadCount, taskGroups, myOpenTasks, overdue, openLeads, followUpsDue, wonThisMonth] =
    await Promise.all([
      getTodayData({ workspaceId: ws, userId: session.userId, isAdmin: session.role === "admin" }),
      prisma.workspace.findUnique({ where: { id: ws }, select: { name: true } }),
      prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } }),
      countUnreadForUser({ workspaceId: ws, userId: session.userId }),
      prisma.task.groupBy({ by: ["status"], where: { workspaceId: ws }, _count: { _all: true } }),
      prisma.task.count({
        where: { workspaceId: ws, status: { not: "done" }, assignees: { some: { userId: session.userId } } },
      }),
      prisma.task.count({ where: { workspaceId: ws, status: { not: "done" }, dueDate: { lt: today } } }),
      prisma.lead.count({ where: { workspaceId: ws, stage: { notIn: ["won", "lost"] } } }),
      prisma.lead.count({
        where: { workspaceId: ws, stage: { notIn: ["won", "lost"] }, nextFollowUpOn: { lte: today } },
      }),
      prisma.lead.count({ where: { workspaceId: ws, stage: "won", closedAt: { gte: monthStart } } }),
    ]);
  if (!workspace || !user) redirect("/signin");

  const total = taskGroups.reduce((n, g) => n + g._count._all, 0);
  const done = taskGroups.find((g) => g.status === "done")?._count._all ?? 0;

  return (
    <TodayScreen
      workspaceName={workspace.name}
      userName={user.name}
      unreadCount={unreadCount}
      data={today_}
      tools={{
        projects: {
          percentDone: total === 0 ? 0 : Math.round((done / total) * 100),
          openTasks: total - done,
          myOpenTasks,
          overdue,
        },
        sales: { openLeads, followUpsDue, wonThisMonth },
      }}
    />
  );
}
