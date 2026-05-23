// Local-store row schemas. These match the *client* shapes the UI already
// consumes (ClientTarget, ClientPlan, ClientMember from
// components/current-plan/types.ts plus equivalent shapes for the other
// entities) — that way pages reading from IndexedDB can hand rows
// directly to React components with no translation.
//
// All dates are ISO strings. All ids are cuids/uuids — strings.

import type { TargetActivityAction, NotificationKind } from "@prisma/client";
import type { TargetStatusValue } from "@/lib/zod-schemas";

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
  planId: string;
  workspaceId: string;
  title: string;
  notes: string | null;
  status: TargetStatusValue;
  dueDate: string | null;
  completedAt: string | null;
  ownerUserId: string | null;
  ownerName: string | null;
  createdBy: string | null;
  carriedOverFrom: string | null;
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
};

// Bookkeeping row: when was this workspace's data last hydrated from
// the server? Used by the future delta-sync slab to ask "give me
// everything since X". One row per (userId, workspaceId).
export type LocalSyncCursor = {
  userId: string;
  workspaceId: string;
  lastPulledAt: string; // ISO
};
