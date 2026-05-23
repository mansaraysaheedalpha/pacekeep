// Bulk-pull endpoint for the L3 local-first read model. The client
// calls this on sign-in and on workspace switch to seed IndexedDB
// with everything needed to render the workspace's pages without a
// server round-trip.
//
// What it returns:
//   user          — the signed-in user (id, name, email)
//   memberships   — every workspace this user belongs to (id, name,
//                    slug, role) so the workspace switcher and the
//                    profile list work from local immediately
//   workspace     — the *current* workspace's row
//   members       — current-workspace members (denormalised name+email)
//   plans         — all plans in the current workspace
//   targets       — all targets in the current workspace
//   activity      — recent target activity (last 200 rows, newest first)
//   notifications — current workspace's last 50 notifications for this
//                    user, plus the unread count
//   preferences   — this user's notification preferences (created with
//                    defaults if missing)
//
// Auth: standard session. Uses getOptionalSession + explicit 401 (not
// getCurrentSession + redirect) — route handlers can't redirect to
// /signin and have the client recover gracefully. With 401 the client
// just sees res.ok === false, logs, and falls back to the existing
// server-rendered props for that page render.
//
// Returned shapes already match the LocalUser / LocalWorkspace / ...
// types in lib/local/types.ts. The client just writes them to IndexedDB.

import { NextResponse } from "next/server";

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
import { getTargetsForPlan } from "@/lib/db/queries/targets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getOptionalSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "unauth" },
      { status: 401 },
    );
  }

  const [
    user,
    workspace,
    memberships,
    members,
    grouped,
    notifications,
    unreadCount,
    preferences,
  ] = await Promise.all([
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
    getAllPlansWithCounts(session.workspaceId),
    listNotificationsForUser({
      workspaceId: session.workspaceId,
      userId: session.userId,
      limit: 50,
    }),
    countUnreadForUser({
      workspaceId: session.workspaceId,
      userId: session.userId,
    }),
    getOrCreatePreferences(session.userId),
  ]);

  if (!user || !workspace) {
    return NextResponse.json({ ok: false, error: "session_invalid" }, { status: 401 });
  }

  // Flatten grouped plans into a single list — the client will group
  // again from its own date logic. Including archived so the All Plans
  // page can render past entries from local.
  const plans = [
    ...(grouped.current ? [grouped.current] : []),
    ...grouped.upcoming,
    ...grouped.past,
  ].map((p) => ({
    id: p.id,
    workspaceId: p.workspaceId,
    name: p.name,
    startsOn: p.startsOn.toISOString(),
    endsOn: p.endsOn.toISOString(),
    archivedAt: p.archivedAt ? p.archivedAt.toISOString() : null,
  }));

  // Pull targets for every plan in this workspace. For our scale
  // (3-5 users, dozens of targets per plan) this is fine; later we
  // could paginate per plan or push deltas only.
  const targetsArrays = await Promise.all(
    plans.map((p) => getTargetsForPlan(session.workspaceId, p.id)),
  );
  const targets = targetsArrays.flat().map((t) => ({
    id: t.id,
    planId: t.planId,
    workspaceId: t.workspaceId,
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

  // Recent activity across all targets. 200 rows is a soft cap; the
  // detail page only renders the rows for one target, but pulling
  // workspace-wide once is cheaper than per-target on demand.
  const activityRows = await prisma.targetActivity.findMany({
    where: { workspaceId: session.workspaceId },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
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

  const localNotifications = notifications.map((n) => ({
    id: n.id,
    workspaceId: n.workspaceId,
    userId: n.userId,
    kind: n.kind,
    targetId: n.targetId,
    targetTitle: n.target?.title ?? null,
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

  return NextResponse.json({
    ok: true,
    serverTime: new Date().toISOString(),
    user,
    workspace,
    memberships: localMemberships,
    members: localMembers,
    plans,
    targets,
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
    },
  });
}
