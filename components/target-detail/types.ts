import type { TargetActivityAction } from "@prisma/client";

export type ClientActivityRow = {
  id: string;
  action: TargetActivityAction;
  userId: string | null;
  userName: string | null;
  createdAt: string;
  payload: Record<string, unknown> | null;
};
