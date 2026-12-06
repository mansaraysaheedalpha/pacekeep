import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { countUnreadForUser } from "@/lib/db/queries/notifications";
import { todayUtc } from "@/lib/date";
import { getTodayData } from "@/lib/db/queries/today";
import { TodayScreen } from "@/components/home/today-screen";
import { pendingApprovals } from "@/lib/proposals/service";
import { proposalLabel } from "@/lib/proposals/logic";
import { careAlerts } from "@/lib/clients/service";
import { openInvoices } from "@/lib/invoices/service";
import { invoiceLabel } from "@/lib/invoices/logic";

// Discounts waiting for an admin, one row per proposal.
function groupApprovals(items: Awaited<ReturnType<typeof pendingApprovals>>) {
  const map = new Map<string, { id: string; label: string; company: string; lines: number }>();
  for (const i of items) {
    const p = i.proposal;
    const row = map.get(p.id) ?? { id: p.id, label: proposalLabel(p.number, p.version), company: p.lead.company, lines: 0 };
    row.lines++;
    map.set(p.id, row);
  }
  return [...map.values()];
}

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

  const [approvals, today_, workspace, user, unreadCount, taskGroups, myOpenTasks, overdue, openLeads, followUpsDue, wonThisMonth, guideStarted] =
    await Promise.all([
      session.role === "admin" ? pendingApprovals(ws) : Promise.resolve([]),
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
      // New here? Anyone who hasn't opened the Guide or finished a topic.
      Promise.all([
        prisma.guideProgress.count({ where: { workspaceId: ws, userId: session.userId } }),
        prisma.guideChat.count({ where: { workspaceId: ws, userId: session.userId } }),
      ]).then(([a, b]) => a + b > 0),
    ]);
  if (!workspace || !user) redirect("/signin");
  const [alerts, open] = await Promise.all([careAlerts(ws), openInvoices(ws)]);
  const moneyRows = [
    ...open
      .filter((i) => i.state === "overdue")
      .sort((a, b) => a.dueOn.getTime() - b.dueOn.getTime())
      .map((i) => ({
        key: `inv-${i.id}`, href: `/crm/invoices/${i.id}`, kind: "overdue" as const, title: `${i.lead.company} · ${invoiceLabel(i.number)}`,
        detail: `Overdue since ${i.dueOn.toISOString().slice(0, 10)} · ${i.currency} ${i.balance.toLocaleString("en-US")} to collect`,
      })),
    ...alerts.map((a) => ({ key: a.key, href: `/crm/clients/${a.clientId}`, kind: a.kind, title: a.company, detail: a.text })),
  ];

  const total = taskGroups.reduce((n, g) => n + g._count._all, 0);
  const done = taskGroups.find((g) => g.status === "done")?._count._all ?? 0;

  return (
    <TodayScreen
      workspaceName={workspace.name}
      userName={user.name}
      unreadCount={unreadCount}
      newcomer={!guideStarted}
      data={today_}
      approvals={groupApprovals(approvals)}
      moneyRows={moneyRows}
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
