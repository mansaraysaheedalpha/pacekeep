import "server-only";

import { prisma } from "@/lib/db/prisma";
import { todayUtc } from "@/lib/date";

// Builds the deterministic, structured digest for a single team for
// the past 7 calendar days (ending at UTC midnight today). No LLM
// is involved: the cron mints these rows directly, and the inbox
// renders them via lib/activity/describe.ts. An LLM polish/translation
// layer is a future chunk — when it lands, it'll consume this same
// `TeamDigestData` shape so the prompt has a fixed input contract.
//
// "Stalled" is defined as: an active (not done, not blocked) task
// whose most recent task_activity row is more than 7 days old. We
// include `assigneeUserId` because the digest text references it.

export type TeamDigestData = {
  workspaceId: string;
  // BCP-47 / ISO 639 code as stored on the workspace (`workspaces.locale`,
  // default `"en"`). Threaded through so the LLM polish layer can write
  // the summary + suggestions in the workspace's language. UI chrome
  // around the card stays English — full i18n is separate work.
  locale: string;
  teamId: string;
  teamName: string;
  windowStart: string; // ISO
  windowEnd: string; // ISO
  completedLastWeek: { count: number; samples: string[] };
  inProgress: { count: number };
  blocked: { count: number; items: Array<{ id: string; title: string; assigneeName: string | null; reason?: string | null }> };
  overdue: { count: number; items: Array<{ id: string; title: string; assigneeName: string | null; dueDate: string }> };
  stalledOwners: Array<{ userId: string; name: string; stalledTaskCount: number }>;
  perTargetProgress: Array<{
    id: string;
    title: string;
    totalTasks: number;
    doneTasks: number;
  }>;
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const STALL_THRESHOLD_DAYS = 7;
const SAMPLE_LIMIT = 5;

export async function buildTeamDigest(
  workspaceId: string,
  teamId: string,
  now: Date = new Date(),
): Promise<TeamDigestData | null> {
  // Anchor the window to UTC midnight today, looking back 7 days.
  const today = todayUtc(now);
  const windowStart = new Date(today.getTime() - 7 * MS_PER_DAY);
  const stallCutoff = new Date(today.getTime() - STALL_THRESHOLD_DAYS * MS_PER_DAY);

  const team = await prisma.team.findFirst({
    where: { id: teamId, workspaceId },
    select: {
      id: true,
      name: true,
      archivedAt: true,
      workspace: { select: { locale: true } },
    },
  });
  if (!team || team.archivedAt) return null;

  // Pull every task under the team's targets in one go. The team has
  // few targets in practice (< ~20), and each target has few tasks
  // (< ~20); a single findMany is cheaper than several aggregates.
  const tasks = await prisma.task.findMany({
    where: {
      workspaceId,
      target: { teamId },
    },
    select: {
      id: true,
      title: true,
      status: true,
      blockedReason: true,
      dueDate: true,
      completedAt: true,
      // Multi-assignee join. The digest reports per-task assignee
      // names verbatim; for stalled-by-owner accounting we credit
      // EACH assignee once so a stalled multi-assignee task shows
      // up under every assigned person (which is the right blame
      // model — the whole assignee set is responsible).
      assignees: {
        select: {
          userId: true,
          user: { select: { name: true } },
        },
      },
      targetId: true,
      updatedAt: true,
      activity: {
        select: { createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  // Per-target progress. We re-fetch the parent target titles in a
  // single query to avoid relying on the cached title from each task.
  const targets = await prisma.target.findMany({
    where: { workspaceId, teamId },
    select: { id: true, title: true },
  });

  // ─── bucket the tasks ────────────────────────────────────────────
  const completedLastWeek: string[] = [];
  let completedCount = 0;
  let inProgressCount = 0;
  const blockedItems: TeamDigestData["blocked"]["items"] = [];
  const overdueItems: TeamDigestData["overdue"]["items"] = [];
  const stalledByOwner = new Map<
    string,
    { name: string; count: number }
  >();
  const targetCounts = new Map<string, { total: number; done: number }>();

  for (const t of tasks) {
    const counts =
      targetCounts.get(t.targetId) ?? { total: 0, done: 0 };
    counts.total += 1;
    if (t.status === "done") counts.done += 1;
    targetCounts.set(t.targetId, counts);

    if (t.status === "done") {
      if (
        t.completedAt &&
        t.completedAt.getTime() >= windowStart.getTime()
      ) {
        completedCount += 1;
        if (completedLastWeek.length < SAMPLE_LIMIT) {
          completedLastWeek.push(t.title);
        }
      }
      continue;
    }

    if (t.status === "in_progress") inProgressCount += 1;

    // Render multi-assignee as a comma-joined name list for the
    // human-readable digest blocks. Empty array → null so the LLM
    // prompt template renders "Unassigned" rather than an empty string.
    const assigneeNamesLine =
      t.assignees.length === 0
        ? null
        : t.assignees.map((a) => a.user.name).join(", ");

    if (t.status === "blocked") {
      blockedItems.push({
        id: t.id,
        title: t.title,
        assigneeName: assigneeNamesLine,
        reason: t.blockedReason,
      });
    }

    // The earlier `continue` for done tasks means `t.status` is
    // narrowed to non-done here; we only need to check the date.
    if (t.dueDate && t.dueDate.getTime() < today.getTime()) {
      overdueItems.push({
        id: t.id,
        title: t.title,
        assigneeName: assigneeNamesLine,
        dueDate: t.dueDate.toISOString(),
      });
    }

    // Stalled: active task whose most recent activity (or update) is
    // older than the cutoff. Credit EACH assignee with one stalled
    // task so the by-owner roll-up reflects shared accountability —
    // a multi-assignee stalled task pings every assignee.
    const lastTouch =
      t.activity[0]?.createdAt.getTime() ?? t.updatedAt.getTime();
    if (t.status !== "blocked" && lastTouch < stallCutoff.getTime()) {
      for (const a of t.assignees) {
        const prev = stalledByOwner.get(a.userId);
        if (prev) {
          prev.count += 1;
        } else {
          stalledByOwner.set(a.userId, {
            name: a.user.name,
            count: 1,
          });
        }
      }
    }
  }

  const stalledOwners = Array.from(stalledByOwner.entries())
    .map(([userId, v]) => ({
      userId,
      name: v.name,
      stalledTaskCount: v.count,
    }))
    .sort((a, b) => b.stalledTaskCount - a.stalledTaskCount);

  const perTargetProgress = targets
    .map((t) => {
      const c = targetCounts.get(t.id) ?? { total: 0, done: 0 };
      return {
        id: t.id,
        title: t.title,
        totalTasks: c.total,
        doneTasks: c.done,
      };
    })
    // Hide empty targets — noise.
    .filter((t) => t.totalTasks > 0)
    // Lowest-completion first so admins see what needs nudging.
    .sort((a, b) => {
      const ap = a.totalTasks === 0 ? 0 : a.doneTasks / a.totalTasks;
      const bp = b.totalTasks === 0 ? 0 : b.doneTasks / b.totalTasks;
      return ap - bp;
    });

  return {
    workspaceId,
    locale: team.workspace.locale,
    teamId: team.id,
    teamName: team.name,
    windowStart: windowStart.toISOString(),
    windowEnd: today.toISOString(),
    completedLastWeek: {
      count: completedCount,
      samples: completedLastWeek,
    },
    inProgress: { count: inProgressCount },
    blocked: {
      count: blockedItems.length,
      items: blockedItems.slice(0, SAMPLE_LIMIT),
    },
    overdue: {
      count: overdueItems.length,
      items: overdueItems
        .sort(
          (a, b) =>
            new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime(),
        )
        .slice(0, SAMPLE_LIMIT),
    },
    stalledOwners,
    perTargetProgress,
  };
}

// Returns true if the digest carries any signal worth notifying about.
// A team with zero activity in the past week and no overdue / blocked /
// stalled work is "all quiet" — we skip minting a notification for it
// so team admins don't get a noisy "you have 0 of 0" digest every week
// when the team is dormant.
export function digestHasSignal(d: TeamDigestData): boolean {
  return (
    d.completedLastWeek.count > 0 ||
    d.inProgress.count > 0 ||
    d.blocked.count > 0 ||
    d.overdue.count > 0 ||
    d.stalledOwners.length > 0
  );
}
