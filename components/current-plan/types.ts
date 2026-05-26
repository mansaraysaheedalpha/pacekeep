import type { TargetWithRelations } from "@/lib/db/queries/targets";
import type {
  TargetCadenceValue,
  TargetStatusValue,
} from "@/lib/zod-schemas";

// Client-side shape: dates serialised to ISO strings so they survive
// server-to-client transit cleanly. Status is the enum string.
//
// v2 (migration 20260526000000) dropped target-level ownerUserId and
// dueDate. Targets are team-owned; endsOn doubles as the due date.
// Individual accountability and intra-window deadlines live on Task.
export type ClientTarget = {
  id: string;
  // Nullable since the v2 write path: v2 targets attach to a Team +
  // cadence instead of a Plan. Existing v1 callers still get a string.
  planId: string | null;
  workspaceId: string;
  // v2 fields. Nullable for v1 back-compat.
  teamId: string | null;
  cadence: TargetCadenceValue | null;
  startsOn: string | null;
  endsOn: string | null;
  title: string;
  notes: string | null;
  status: TargetStatusValue;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ClientPlan = {
  id: string;
  workspaceId: string;
  name: string;
  startsOn: string;
  endsOn: string;
};

export type ClientMember = {
  userId: string;
  name: string;
  email: string;
};

export function toClientTarget(t: TargetWithRelations): ClientTarget {
  return {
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
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}
