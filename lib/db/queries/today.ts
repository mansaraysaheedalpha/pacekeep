import "server-only";

import { prisma } from "@/lib/db/prisma";
import { todayUtc } from "@/lib/date";
import { isStale } from "@/lib/crm/constants";
import { quoteTotals } from "@/lib/crm/quotes";

// Everything the Today screen shows, gathered in one round of parallel
// queries. All reads are scoped to the session's workspace.

const DAY_MS = 24 * 60 * 60 * 1000;

export type TodayTask = {
  id: string;
  title: string;
  targetId: string;
  targetTitle: string;
  dueDate: string | null;
  status: "todo" | "in_progress" | "done" | "blocked";
  blockedReason: string | null;
};

export type TodayLead = {
  id: string;
  company: string;
  nextAction: string | null;
  nextFollowUpOn: string | null;
  daysIdle: number;
};

export type TodayAnnouncement = {
  id: string;
  body: string;
  pinned: boolean;
  createdAt: string;
  authorName: string | null;
  teamName: string | null;
  canDelete: boolean;
};

export type CompanyView = {
  percentDone: number;
  totalTasks: number;
  overdueTasks: number;
  blocked: { id: string; title: string; targetId: string; targetTitle: string; assignees: string[]; blockedReason: string | null }[];
  wonThisWeek: { count: number; value: number };
  openQuotesValue: number;
  openQuotesCount: number;
  openLeads: number;
  followUpsDueAll: number;
};

export type TodayData = {
  overdueTasks: TodayTask[];
  blockedTasks: TodayTask[];
  dueTodayTasks: TodayTask[];
  thisWeekTasks: TodayTask[];
  followUpsDue: TodayLead[];
  dueTodayFollowUps: TodayLead[];
  goingCold: TodayLead[];
  week: { tasksDone: number; quotesSent: number; dealsWon: number };
  announcements: TodayAnnouncement[];
  postableTeams: { id: string; name: string }[];
  canPostToEveryone: boolean;
  company: CompanyView | null;
  // Admins only: company facts past their review date.
  staleFacts: number;
};

export async function getTodayData(params: {
  workspaceId: string;
  userId: string;
  isAdmin: boolean;
  now?: Date;
}): Promise<TodayData> {
  const { workspaceId: ws, userId, isAdmin } = params;
  const now = params.now ?? new Date();
  const today = todayUtc(now);
  const tomorrow = new Date(today.getTime() + DAY_MS);
  const weekEnd = new Date(today.getTime() + 7 * DAY_MS);
  // Monday of the current week (UTC).
  const weekStart = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * DAY_MS);
  const open = { notIn: ["won", "lost"] as ("won" | "lost")[] };

  const [myTasks, myLeads, tasksDone, quotesSent, dealsWon, memberships, announcements] = await Promise.all([
    prisma.task.findMany({
      where: { workspaceId: ws, status: { not: "done" }, assignees: { some: { userId } } },
      select: {
        id: true,
        title: true,
        status: true,
        blockedReason: true,
        dueDate: true,
        target: { select: { id: true, title: true } },
      },
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: 200,
    }),
    prisma.lead.findMany({
      where: { workspaceId: ws, ownerId: userId, stage: open },
      select: { id: true, company: true, nextAction: true, nextFollowUpOn: true, updatedAt: true },
      orderBy: [{ nextFollowUpOn: { sort: "asc", nulls: "last" } }],
      take: 300,
    }),
    prisma.task.count({
      where: { workspaceId: ws, status: "done", completedAt: { gte: weekStart }, assignees: { some: { userId } } },
    }),
    prisma.quote.count({ where: { workspaceId: ws, createdBy: userId, sentAt: { gte: weekStart } } }),
    prisma.lead.count({ where: { workspaceId: ws, ownerId: userId, stage: "won", closedAt: { gte: weekStart } } }),
    prisma.teamMember.findMany({
      where: { workspaceId: ws, userId, team: { archivedAt: null } },
      select: { role: true, team: { select: { id: true, name: true } } },
    }),
    prisma.announcement.findMany({
      where: {
        workspaceId: ws,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: {
        id: true,
        body: true,
        pinned: true,
        createdAt: true,
        teamId: true,
        authorId: true,
        author: { select: { name: true } },
        team: { select: { name: true } },
      },
      orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
      take: 30,
    }),
  ]);

  const toTask = (t: (typeof myTasks)[number]): TodayTask => ({
    id: t.id,
    title: t.title,
    targetId: t.target.id,
    targetTitle: t.target.title,
    dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    status: t.status,
    blockedReason: t.blockedReason,
  });
  const overdueTasks: TodayTask[] = [];
  const blockedTasks: TodayTask[] = [];
  const dueTodayTasks: TodayTask[] = [];
  const thisWeekTasks: TodayTask[] = [];
  for (const t of myTasks) {
    if (t.status === "blocked") blockedTasks.push(toTask(t));
    else if (t.dueDate && t.dueDate < today) overdueTasks.push(toTask(t));
    else if (t.dueDate && t.dueDate < tomorrow) dueTodayTasks.push(toTask(t));
    else if (t.dueDate && t.dueDate < weekEnd) thisWeekTasks.push(toTask(t));
  }

  const toLead = (l: (typeof myLeads)[number]): TodayLead => ({
    id: l.id,
    company: l.company,
    nextAction: l.nextAction,
    nextFollowUpOn: l.nextFollowUpOn ? l.nextFollowUpOn.toISOString() : null,
    daysIdle: Math.floor((now.getTime() - l.updatedAt.getTime()) / DAY_MS),
  });
  const followUpsDue: TodayLead[] = [];
  const dueTodayFollowUps: TodayLead[] = [];
  const goingCold: TodayLead[] = [];
  for (const l of myLeads) {
    if (l.nextFollowUpOn && l.nextFollowUpOn < today) followUpsDue.push(toLead(l));
    else if (l.nextFollowUpOn && l.nextFollowUpOn < tomorrow) dueTodayFollowUps.push(toLead(l));
    else if (isStale(l.updatedAt, now)) goingCold.push(toLead(l));
  }

  const myTeamIds = new Set(memberships.map((m) => m.team.id));
  const visible = announcements
    .filter((a) => a.teamId === null || myTeamIds.has(a.teamId) || isAdmin)
    .slice(0, 8)
    .map<TodayAnnouncement>((a) => ({
      id: a.id,
      body: a.body,
      pinned: a.pinned,
      createdAt: a.createdAt.toISOString(),
      authorName: a.author?.name ?? null,
      teamName: a.team?.name ?? null,
      canDelete: isAdmin || a.authorId === userId,
    }));

  let postableTeams = memberships.filter((m) => m.role === "team_admin").map((m) => m.team);
  if (isAdmin) {
    postableTeams = await prisma.team.findMany({
      where: { workspaceId: ws, archivedAt: null },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
  }

  return {
    overdueTasks,
    blockedTasks,
    dueTodayTasks,
    thisWeekTasks,
    followUpsDue,
    dueTodayFollowUps,
    goingCold,
    week: { tasksDone, quotesSent, dealsWon },
    announcements: visible,
    postableTeams,
    canPostToEveryone: isAdmin,
    company: isAdmin ? await getCompanyView(ws, today, weekStart) : null,
    staleFacts: isAdmin ? await prisma.companyFact.count({ where: { workspaceId: ws, reviewBy: { lt: now } } }) : 0,
  };
}

async function getCompanyView(ws: string, today: Date, weekStart: Date): Promise<CompanyView> {
  const [groups, overdueTasks, blocked, won, openQuotes, openLeads, followUpsDueAll] = await Promise.all([
    prisma.task.groupBy({ by: ["status"], where: { workspaceId: ws }, _count: { _all: true } }),
    prisma.task.count({ where: { workspaceId: ws, status: { not: "done" }, dueDate: { lt: today } } }),
    prisma.task.findMany({
      where: { workspaceId: ws, status: "blocked" },
      select: {
        id: true,
        title: true,
        blockedReason: true,
        target: { select: { id: true, title: true } },
        assignees: { select: { user: { select: { name: true } } } },
      },
      orderBy: { updatedAt: "desc" },
      take: 5,
    }),
    prisma.lead.aggregate({
      where: { workspaceId: ws, stage: "won", closedAt: { gte: weekStart } },
      _count: { _all: true },
      _sum: { value: true },
    }),
    prisma.quote.findMany({
      where: { workspaceId: ws, status: "sent" },
      select: { discount: true, taxPercent: true, items: { select: { description: true, quantity: true, unitPrice: true } } },
      take: 500,
    }),
    prisma.lead.count({ where: { workspaceId: ws, stage: { notIn: ["won", "lost"] } } }),
    prisma.lead.count({
      where: { workspaceId: ws, stage: { notIn: ["won", "lost"] }, nextFollowUpOn: { lte: today } },
    }),
  ]);
  const total = groups.reduce((n, g) => n + g._count._all, 0);
  const done = groups.find((g) => g.status === "done")?._count._all ?? 0;
  return {
    percentDone: total === 0 ? 0 : Math.round((done / total) * 100),
    totalTasks: total,
    overdueTasks,
    blocked: blocked.map((b) => ({
      id: b.id,
      title: b.title,
      targetId: b.target.id,
      targetTitle: b.target.title,
      assignees: b.assignees.map((a) => a.user.name),
      blockedReason: b.blockedReason,
    })),
    wonThisWeek: { count: won._count._all, value: won._sum.value ?? 0 },
    openQuotesValue: openQuotes.reduce((n, q) => n + quoteTotals(q.items, q.discount, q.taxPercent).total, 0),
    openQuotesCount: openQuotes.length,
    openLeads,
    followUpsDueAll,
  };
}
