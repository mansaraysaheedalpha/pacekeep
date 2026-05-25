"use client";

import {
  assignTargetAction,
  createTargetAction,
  deleteTargetAction,
  updateTargetAction,
  updateTargetStatusAction,
} from "@/app/_actions/targets";
import {
  assignTaskAction,
  createTaskAction,
  deleteTaskAction,
  updateTaskAction,
  updateTaskStatusAction,
} from "@/app/_actions/tasks";
import {
  addTeamMemberAction,
  archiveTeamAction,
  createTeamAction,
  removeTeamMemberAction,
  updateTeamAction,
  updateTeamMemberRoleAction,
} from "@/app/_actions/teams";
import { markNotificationReadAction } from "@/app/_actions/notifications";

import type { QueueableAction } from "./types";

// Map a queued mutation's (action, args) onto the corresponding server
// action call, attaching the clientOpId so the server-side idempotency
// layer (Slab 1) can dedupe replays.
//
// Args are typed as `unknown` at the boundary; each action narrows. The
// server actions themselves Zod-validate on every call, so a malformed
// queue entry (e.g. left over from a schema change in a future
// version) will surface as a structured `fieldErrors` failure rather
// than a runtime crash — which the drain loop translates to "conflict"
// and surfaces to the user.

export type ServerActionResult =
  | { ok: true; data: unknown }
  | { ok: false; fieldErrors: Record<string, string | undefined> };

export async function executeMutation(params: {
  action: QueueableAction;
  args: Record<string, unknown>;
  clientOpId: string;
}): Promise<ServerActionResult> {
  const payload = { ...params.args, clientOpId: params.clientOpId };

  switch (params.action) {
    case "updateTargetStatus":
      // Each server action's Zod schema accepts `unknown` and validates.
      // The `as` casts here only assert the union — type narrowing of
      // the inner shape is the server action's responsibility.
      return updateTargetStatusAction(
        payload as Parameters<typeof updateTargetStatusAction>[0],
      );
    case "updateTarget":
      return updateTargetAction(
        payload as Parameters<typeof updateTargetAction>[0],
      );
    case "assignTarget":
      return assignTargetAction(
        payload as Parameters<typeof assignTargetAction>[0],
      );
    case "createTarget":
      return createTargetAction(
        payload as Parameters<typeof createTargetAction>[0],
      );
    case "deleteTarget":
      return deleteTargetAction(
        payload as Parameters<typeof deleteTargetAction>[0],
      );
    case "createTask":
      return createTaskAction(
        payload as Parameters<typeof createTaskAction>[0],
      );
    case "updateTask":
      return updateTaskAction(
        payload as Parameters<typeof updateTaskAction>[0],
      );
    case "updateTaskStatus":
      return updateTaskStatusAction(
        payload as Parameters<typeof updateTaskStatusAction>[0],
      );
    case "assignTask":
      return assignTaskAction(
        payload as Parameters<typeof assignTaskAction>[0],
      );
    case "deleteTask":
      return deleteTaskAction(
        payload as Parameters<typeof deleteTaskAction>[0],
      );
    case "createTeam":
      return createTeamAction(
        payload as Parameters<typeof createTeamAction>[0],
      );
    case "updateTeam":
      return updateTeamAction(
        payload as Parameters<typeof updateTeamAction>[0],
      );
    case "archiveTeam":
      return archiveTeamAction(
        payload as Parameters<typeof archiveTeamAction>[0],
      );
    case "addTeamMember":
      return addTeamMemberAction(
        payload as Parameters<typeof addTeamMemberAction>[0],
      );
    case "removeTeamMember":
      return removeTeamMemberAction(
        payload as Parameters<typeof removeTeamMemberAction>[0],
      );
    case "updateTeamMemberRole":
      return updateTeamMemberRoleAction(
        payload as Parameters<typeof updateTeamMemberRoleAction>[0],
      );
    case "markNotificationRead":
      return markNotificationReadAction(
        payload as Parameters<typeof markNotificationReadAction>[0],
      );
  }
}
