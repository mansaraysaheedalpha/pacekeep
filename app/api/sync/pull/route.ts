// Bulk + delta pull endpoint for the L3 local-first read model.
//
// Two modes, decided by the optional ?since=<ISO> query parameter:
//
//   FULL  (?since absent or invalid)
//     Returns the entire workspace payload — user, workspace, all
//     plans, all targets, last 200 activity rows, last 50
//     notifications, members, memberships, preferences. The client
//     clear-and-puts each scoped store.
//
//   DELTA (?since present, valid ISO)
//     Returns only rows that have changed since the cursor:
//       plans      — WHERE updatedAt > since
//       targets    — WHERE updatedAt > since
//       activity   — WHERE createdAt > since (append-only)
//       tombstones — WHERE deletedAt > since (so the client can drop
//                     hard-deleted rows from local)
//     For entities without a per-row "updatedAt" suitable for delta
//     (members, notifications, preferences, memberships, user,
//     workspace) we still return the full small row set. They're
//     bounded and cheap.
//
//     The client merges (put per row, not clear) and applies
//     tombstones as local deletes. The cursor advances to
//     serverTime regardless of mode.
//
// Auth: getOptionalSession + 401 (route handler safe — no redirect).

import { NextResponse } from "next/server";
import { TombstoneEntityType } from "@prisma/client";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { listMembers } from "@/lib/db/queries/members";
import { getAllPlansWithCounts } from "@/lib/db/queries/plans";
import { getMembershipsForUser } from "@/lib/db/queries/workspaces";
import {
  countUnreadForUser,
  getOrCreatePreferences,
  listNotificationsForUser,
} from "@/lib/db/queries/notifications";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseSince(raw: string | null): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

export async function GET(req: Request) {
  const session = await getOptionalSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "unauth" },
      { status: 401 },
    );
  }

  const url = new URL(req.url);
  const since = parseSince(url.searchParams.get("since"));
  const isDelta = since !== null;

  const [user, workspace, memberships, members, preferences, unreadCount] =
    await Promise.all([
      prisma.user.findUnique({
        where: { id: session.userId },
        select: { id: true, name: true, email: true },
      }),
      prisma.workspace.findUnique({
        where: { id: session.workspaceId },
        select: { id: true, name: true, slug: true },
      }),
      getMembershipsForUser(session.userId),
      listMembers(session.workspaceId),
      getOrCreatePreferences(session.userId),
      countUnreadForUser({
        workspaceId: session.workspaceId,
        userId: session.userId,
      }),
    ]);

  if (!user || !workspace) {
    return NextResponse.json(
      { ok: false, error: "session_invalid" },
      { status: 401 },
    );
  }

  // --- Plans -------------------------------------------------------
  // In delta mode, query plans directly with updatedAt > since (no
  // grouping needed — client re-groups). In full mode, use the
  // existing grouped helper to avoid drift between the two paths'
  // includes.
  let plansRows;
  if (isDelta) {
    plansRows = await prisma.plan.findMany({
      where: { workspaceId: session.workspaceId, updatedAt: { gt: since } },
      select: {
        id: true,
        workspaceId: true,
        name: true,
        startsOn: true,
        endsOn: true,
        archivedAt: true,
      },
    });
  } else {
    const grouped = await getAllPlansWithCounts(session.workspaceId);
    plansRows = [
      ...(grouped.current ? [grouped.current] : []),
      ...grouped.upcoming,
      ...grouped.past,
    ];
  }
  const plans = plansRows.map((p) => ({
    id: p.id,
    workspaceId: p.workspaceId,
    name: p.name,
    startsOn: p.startsOn.toISOString(),
    endsOn: p.endsOn.toISOString(),
    archivedAt: p.archivedAt ? p.archivedAt.toISOString() : null,
  }));

  // --- Targets -----------------------------------------------------
  let targetRows;
  if (isDelta) {
    targetRows = await prisma.target.findMany({
      where: { workspaceId: session.workspaceId, updatedAt: { gt: since } },
      select: {
        id: true,
        planId: true,
        workspaceId: true,
        teamId: true,
        cadence: true,
        startsOn: true,
        endsOn: true,
        title: true,
        notes: true,
        status: true,
        dueDate: true,
        completedAt: true,
        ownerUserId: true,
        carriedOverFrom: true,
        createdBy: true,
        createdAt: true,
        updatedAt: true,
        owner: { select: { id: true, name: true, email: true } },
      },
    });
  } else {
    // Workspace-scoped — covers both v1 (plan-bound) and v2 (no plan,
    // team + cadence instead) targets in one query. The previous
    // plan-by-plan walk silently dropped every v2 target.
    targetRows = await prisma.target.findMany({
      where: { workspaceId: session.workspaceId },
      select: {
        id: true,
        planId: true,
        workspaceId: true,
        teamId: true,
        cadence: true,
        startsOn: true,
        endsOn: true,
        title: true,
        notes: true,
        status: true,
        dueDate: true,
        completedAt: true,
        ownerUserId: true,
        carriedOverFrom: true,
        createdBy: true,
        createdAt: true,
        updatedAt: true,
        owner: { select: { id: true, name: true, email: true } },
      },
    });
  }
  const targets = targetRows.map((t) => ({
    id: t.id,
    planId: t.planId,
    workspaceId: t.workspaceId,
    teamId: t.teamId,
    cadence: t.cadence,
    startsOn: t.startsOn ? t.startsOn.toISOString() : null,
    endsOn: t.endsOn ? t.endsOn.toISOString() : null,
    title: t.title,
    notes: t.notes,
    status: t.status,
    dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    ownerUserId: t.ownerUserId,
    ownerName: t.owner?.name ?? null,
    createdBy: t.createdBy,
    carriedOverFrom: t.carriedOverFrom,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }));

  // --- Tasks ------------------------------------------------------
  // v2 leaf execution unit. Same delta strategy as targets: filter on
  // updatedAt > since in delta mode, full workspace scan otherwise.
  // Includes the assignee join for the assigneeName field the local
  // store carries.
  const taskRows = await prisma.task.findMany({
    where: {
      workspaceId: session.workspaceId,
      ...(isDelta ? { updatedAt: { gt: since } } : {}),
    },
    select: {
      id: true,
      targetId: true,
      workspaceId: true,
      title: true,
      notes: true,
      status: true,
      dueDate: true,
      dueTime: true,
      completedAt: true,
      assigneeUserId: true,
      assignee: { select: { id: true, name: true } },
      createdBy: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  const tasks = taskRows.map((t) => ({
    id: t.id,
    targetId: t.targetId,
    workspaceId: t.workspaceId,
    title: t.title,
    notes: t.notes,
    status: t.status,
    dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    dueTime: t.dueTime,
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    assigneeUserId: t.assigneeUserId,
    assigneeName: t.assignee?.name ?? null,
    createdBy: t.createdBy,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }));

  // --- Activity ---------------------------------------------------
  const activityRows = await prisma.targetActivity.findMany({
    where: {
      workspaceId: session.workspaceId,
      ...(isDelta ? { createdAt: { gt: since } } : {}),
    },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
    take: isDelta ? 500 : 200, // delta can spike on bursty activity; bigger cap
  });
  const activity = activityRows.map((row) => ({
    id: row.id,
    targetId: row.targetId,
    workspaceId: row.workspaceId,
    userId: row.userId,
    userName: row.user?.name ?? null,
    action: row.action,
    payload:
      row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
        ? (row.payload as Record<string, unknown>)
        : null,
    createdAt: row.createdAt.toISOString(),
  }));

  // --- Notifications ---------------------------------------------
  // Full pull either way — no per-row updatedAt to delta against
  // (readAt updates would be missed by a createdAt > since filter).
  const notifications = await listNotificationsForUser({
    workspaceId: session.workspaceId,
    userId: session.userId,
    limit: 50,
  });
  const localNotifications = notifications.map((n) => ({
    id: n.id,
    workspaceId: n.workspaceId,
    userId: n.userId,
    kind: n.kind,
    targetId: n.targetId,
    targetTitle: n.target?.title ?? null,
    taskId: n.taskId,
    taskTitle: n.task?.title ?? null,
    planId: n.planId,
    planName: n.plan?.name ?? null,
    actorUserId: n.actorUserId,
    actorName: n.actor?.name ?? null,
    payload:
      n.payload && typeof n.payload === "object" && !Array.isArray(n.payload)
        ? (n.payload as Record<string, unknown>)
        : null,
    readAt: n.readAt ? n.readAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  }));

  // --- Tombstones -------------------------------------------------
  // Only relevant in delta mode. Full pulls clear-and-put anyway, so
  // tombstone application would be redundant.
  let tombstones: {
    entityType: TombstoneEntityType;
    entityId: string;
    deletedAt: string;
  }[] = [];
  if (isDelta) {
    const rows = await prisma.tombstone.findMany({
      where: {
        workspaceId: session.workspaceId,
        deletedAt: { gt: since },
      },
      select: { entityType: true, entityId: true, deletedAt: true },
      orderBy: { deletedAt: "asc" },
    });
    tombstones = rows.map((t) => ({
      entityType: t.entityType,
      entityId: t.entityId,
      deletedAt: t.deletedAt.toISOString(),
    }));
  }

  const localMembers = members.map((m) => ({
    workspaceId: session.workspaceId,
    userId: m.userId,
    name: m.name,
    email: m.email,
    role: m.role,
    joinedAt: m.joinedAt.toISOString(),
  }));

  const localMemberships = memberships.map((m) => ({
    id: m.workspace.id,
    name: m.workspace.name,
    slug: m.workspace.slug,
    role: m.role,
  }));

  return NextResponse.json({
    ok: true,
    mode: isDelta ? "delta" : "full",
    serverTime: new Date().toISOString(),
    user,
    workspace,
    memberships: localMemberships,
    members: localMembers,
    plans,
    targets,
    tasks,
    activity,
    notifications: localNotifications,
    unreadCount,
    preferences: {
      userId: preferences.userId,
      pushEnabled: preferences.pushEnabled,
      hasPushSubscription: Boolean(preferences.pushSubscription),
      notifyTargetAssigned: preferences.notifyTargetAssigned,
      notifyTargetDueSoon: preferences.notifyTargetDueSoon,
      notifyTargetOverdue: preferences.notifyTargetOverdue,
      notifyTargetCompletedByOther: preferences.notifyTargetCompletedByOther,
      notifyPlanActivity: preferences.notifyPlanActivity,
      notifyTeamDigest: preferences.notifyTeamDigest,
      notifyWorkspaceDigestRollup: preferences.notifyWorkspaceDigestRollup,
    },
    tombstones,
  });
}
