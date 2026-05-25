import type { TargetActivityAction } from "@prisma/client";
import type { LocalTask } from "@/lib/local/types";

export type ClientActivityRow = {
  id: string;
  action: TargetActivityAction;
  userId: string | null;
  userName: string | null;
  createdAt: string;
  payload: Record<string, unknown> | null;
};

// v2 Task — leaf execution unit under a target. Was a standalone
// type for server→client transit; structurally identical to the L3
// LocalTask now that the local store mirrors tasks. Kept as an alias
// so existing call sites don't churn, and so the "client-side shape"
// surface is one type, not two.
export type ClientTask = LocalTask;
