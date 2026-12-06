// Local-store row schemas. These match the *client* shapes the UI already
// consumes (ClientTarget, ClientPlan, ClientMember from
// components/current-plan/types.ts plus equivalent shapes for the other
// entities) — that way pages reading from IndexedDB can hand rows
// directly to React components with no translation.
//
// All dates are ISO strings. All ids are cuids/uuids — strings.

import type { TargetActivityAction, NotificationKind } from "@prisma/client";
import type {
  TargetCadenceValue,
  TargetStatusValue,
  TaskStatusValue,
} from "@/lib/zod-schemas";

export type LocalUser = {
  id: string;
  name: string;
  email: string;
};

export type LocalWorkspace = {
  id: string;
  name: string;
  slug: string;
};

export type LocalMember = {
  workspaceId: string;
  userId: string;
  name: string;
  email: string;
  role: "admin" | "member";
  joinedAt: string;
};

export type LocalPlan = {
  id: string;
  workspaceId: string;
  name: string;
  startsOn: string;
  endsOn: string;
  archivedAt: string | null;
};

export type LocalTarget = {
  id: string;
  // Nullable since the v2 write path — v2 targets attach to a Team +
  // cadence instead of a Plan. ClientTarget (in components/) is the
  // canonical client shape; this mirrors it.
  planId: string | null;
  workspaceId: string;
  // v2: team-owning + cadence + date window. All nullable for v1
  // back-compat (v1 targets had only planId). endsOn doubles as the
  // de-facto due date — there's no separate dueDate field anymore.
  teamId: string | null;
  cadence: TargetCadenceValue | null;
  startsOn: string | null;
  endsOn: string | null;
  title: string;
  notes: string | null;
  status: TargetStatusValue;
  completedAt: string | null;
  createdBy: string | null;
  carriedOverFrom: string | null;
  createdAt: string;
  updatedAt: string;
};

// One assignee on a LocalTask. We carry the user's display name
// alongside the id so the UI can render avatars/labels without
// joining against the members store on every paint.
export type LocalTaskAssignee = {
  userId: string;
  name: string;
};

// v2 Task — leaf execution unit. Mirrors components/target-detail/types.ts
// ClientTask plus the createdBy field that the local store rounds-trips
// through queue + hydrate. Dates ISO; dueTime is wall-clock HH:MM.
// Multi-assignee (DB v5 / migration 20260530000000): assignees is an
// array; empty means unassigned. The v1 singular assigneeUserId/
// assigneeName fields were dropped.
export type LocalTask = {
  id: string;
  targetId: string;
  workspaceId: string;
  title: string;
  notes: string | null;
  status: TaskStatusValue;
  dueDate: string | null;
  dueTime: string | null;
  completedAt: string | null;
  blockedReason?: string | null;
  assignees: LocalTaskAssignee[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type LocalActivity = {
  id: string;
  targetId: string;
  workspaceId: string;
  userId: string | null;
  userName: string | null;
  action: TargetActivityAction;
  payload: Record<string, unknown> | null;
  createdAt: string;
};

export type LocalNotification = {
  id: string;
  workspaceId: string;
  userId: string;
  kind: NotificationKind;
  targetId: string | null;
  targetTitle: string | null;
  // v2: task notifications carry the leaf id + title resolved
  // server-side via the join in lib/db/queries/notifications.ts.
  // Nullable so target_* / plan_activity rows can keep these as null.
  taskId: string | null;
  taskTitle: string | null;
  planId: string | null;
  planName: string | null;
  actorUserId: string | null;
  actorName: string | null;
  payload: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
};

export type LocalPreferences = {
  userId: string;
  pushEnabled: boolean;
  hasPushSubscription: boolean;
  notifyTargetAssigned: boolean;
  notifyTargetDueSoon: boolean;
  notifyTargetOverdue: boolean;
  notifyTargetCompletedByOther: boolean;
  notifyPlanActivity: boolean;
  notifyTeamDigest: boolean;
  notifyWorkspaceDigestRollup: boolean;
};

// Bookkeeping row: when was this workspace's data last hydrated from
// the server? Used by the future delta-sync slab to ask "give me
// everything since X". One row per (userId, workspaceId).
export type LocalSyncCursor = {
  userId: string;
  workspaceId: string;
  lastPulledAt: string; // ISO
};
