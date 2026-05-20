import type { TargetWithRelations } from "@/lib/db/queries/targets";
import type { TargetStatusValue } from "@/lib/zod-schemas";

// Client-side shape: dates serialised to ISO strings so they survive
// server-to-client transit cleanly. Status is the enum string.
export type ClientTarget = {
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
    title: t.title,
    notes: t.notes,
    status: t.status,
    dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    ownerUserId: t.ownerUserId,
    ownerName: t.owner?.name ?? null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}
