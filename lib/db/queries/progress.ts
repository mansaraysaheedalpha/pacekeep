import "server-only";

import type { TaskStatus } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { todayUtc } from "@/lib/date";

// Read-only rollup for the /progress dashboard: every target in the
// workspace (optionally one team), with its tasks, plus per-status and
// per-person counts. Nothing here mutates — the dashboard is the
// "how are we doing?" view for leadership.

export type StatusCounts = {
  total: number;
  done: number;
  inProgress: number;
  todo: number;
  blocked: number;
  overdue: number;
};

export type ProgressTask = {
  id: string;
  title: string;
  status: TaskStatus;
  blockedReason: string | null;
  dueDate: Date | null;
  overdue: boolean;
  assignees: { userId: string; name: string }[];
};

export type ProgressTarget = {
  id: string;
  title: string;
  status: TaskStatus;
  teamName: string | null;
  startsOn: Date | null;
  endsOn: Date | null;
  counts: StatusCounts;
  tasks: ProgressTask[];
};

export type ProgressPerson = {
  userId: string;
  name: string;
  counts: StatusCounts;
};

export type WorkspaceProgress = {
  overall: StatusCounts;
  targets: ProgressTarget[];
  people: ProgressPerson[];
};

function emptyCounts(): StatusCounts {
  return { total: 0, done: 0, inProgress: 0, todo: 0, blocked: 0, overdue: 0 };
}

function addTask(c: StatusCounts, status: TaskStatus, overdue: boolean) {
  c.total += 1;
  if (status === "done") c.done += 1;
  else if (status === "in_progress") c.inProgress += 1;
  else if (status === "blocked") c.blocked += 1;
  else c.todo += 1;
  if (overdue) c.overdue += 1;
}

export function percentDone(c: StatusCounts): number {
  return c.total === 0 ? 0 : Math.round((c.done / c.total) * 100);
}

export async function getWorkspaceProgress(
  workspaceId: string,
  teamId: string | null,
  now: Date = new Date(),
): Promise<WorkspaceProgress> {
  const today = todayUtc(now);

  const targets = await prisma.target.findMany({
    where: {
      workspaceId,
      ...(teamId ? { teamId } : {}),
      // Hide targets of archived teams; keep teamless legacy targets.
      OR: [{ teamId: null }, { team: { archivedAt: null } }],
    },
    orderBy: [{ startsOn: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    select: {
      id: true,
      title: true,
      status: true,
      startsOn: true,
      endsOn: true,
      team: { select: { name: true } },
      tasks: {
        orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
        select: {
          id: true,
          title: true,
          status: true,
          blockedReason: true,
          dueDate: true,
          assignees: {
            orderBy: { assignedAt: "asc" },
            select: { userId: true, user: { select: { name: true } } },
          },
        },
      },
    },
  });

  const overall = emptyCounts();
  const people = new Map<string, ProgressPerson>();

  const outTargets: ProgressTarget[] = targets.map((t) => {
    const counts = emptyCounts();
    const tasks: ProgressTask[] = t.tasks.map((task) => {
      const overdue =
        task.status !== "done" &&
        task.dueDate !== null &&
        task.dueDate.getTime() < today.getTime();
      addTask(counts, task.status, overdue);
      addTask(overall, task.status, overdue);
      const assignees = task.assignees.map((a) => ({
        userId: a.userId,
        name: a.user.name,
      }));
      for (const a of assignees) {
        let p = people.get(a.userId);
        if (!p) {
          p = { userId: a.userId, name: a.name, counts: emptyCounts() };
          people.set(a.userId, p);
        }
        addTask(p.counts, task.status, overdue);
      }
      return {
        id: task.id,
        title: task.title,
        status: task.status,
        blockedReason: task.blockedReason,
        dueDate: task.dueDate,
        overdue,
        assignees,
      };
    });
    return {
      id: t.id,
      title: t.title,
      status: t.status,
      teamName: t.team?.name ?? null,
      startsOn: t.startsOn,
      endsOn: t.endsOn,
      counts,
      tasks,
    };
  });

  return {
    overall,
    targets: outTargets,
    people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}
