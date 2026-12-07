"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

import { getCurrentSession } from "@/lib/auth/session";
import {
  createTaskInTx,
  deleteTaskInTx,
  setTaskAssigneesInTx,
  updateTaskInTx,
  updateTaskStatusInTx,
  type TaskMutationResult,
  type TaskWithRelations,
} from "@/lib/db/queries/tasks";
import { withIdempotency } from "@/lib/db/idempotency";
import { prisma } from "@/lib/db/prisma";
import { isTeamAdmin } from "@/lib/db/queries/teams";
import {
  canChangeTaskStatus,
  TASK_STATUS_FORBIDDEN_MESSAGE,
} from "@/lib/tasks/permissions";
import { dispatchPushForNotifications } from "@/lib/notifications/push";
import {
  createTaskSchema,
  deleteTaskSchema,
  setTaskAssigneesSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
  type CreateTaskInput,
  type DeleteTaskInput,
  type SetTaskAssigneesInput,
  type UpdateTaskInput,
  type UpdateTaskStatusInput,
} from "@/lib/zod-schemas";

// Server actions for the new Task leaf entity. Pattern mirrors
// app/_actions/targets.ts: Zod-validate on entry, run the mutation
// inside withIdempotency (so the L2 client queue can replay), and
// dispatch any minted notifications via push after the transaction
// commits.
//
// No read-only guard yet. Tasks don't propagate their parent target's
// archive state because v2 cadence/dates live on the target — see the
// note in lib/db/queries/tasks.ts.

type FieldErrors<K extends string> = Partial<Record<K | "form", string>>;
export type ActionResult<T, K extends string = string> =
  | { ok: true; data: T }
  | { ok: false; fieldErrors: FieldErrors<K> };

function fromZod<K extends string>(error: ZodError): FieldErrors<K> {
  const out: FieldErrors<K> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in out)) {
      (out as Record<string, string>)[key] = issue.message;
    }
  }
  return out;
}

function revalidateTask(taskId: string, targetId?: string) {
  revalidatePath("/");
  revalidatePath("/projects");
  revalidatePath("/plans");
  if (targetId) revalidatePath(`/targets/${targetId}`);
  revalidatePath(`/tasks/${taskId}`);
}

// Strip notifications before caching idempotent results — replays must
// never re-fire push. Same shape and reasoning as targets.ts.
function stripNotifications(
  r: TaskMutationResult | null,
): TaskMutationResult | null {
  if (!r) return r;
  return { task: r.task, notifications: [] };
}

export async function createTaskAction(
  raw: CreateTaskInput,
): Promise<ActionResult<TaskWithRelations, keyof CreateTaskInput>> {
  const session = await getCurrentSession();
  const parsed = createTaskSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withIdempotency<TaskMutationResult | null>(
    {
      userId: session.userId,
      clientOpId: parsed.data.clientOpId,
      action: "createTask",
      serialize: stripNotifications,
    },
    (tx) =>
      createTaskInTx(tx, {
        workspaceId: session.workspaceId,
        userId: session.userId,
        targetId: parsed.data.targetId,
        title: parsed.data.title,
        notes: parsed.data.notes ?? null,
        assigneeUserIds: parsed.data.assigneeUserIds ?? [],
        dueDate: parsed.data.dueDate ?? null,
        dueTime: parsed.data.dueTime ?? null,
      }),
  );

  if (!result.value) {
    return {
      ok: false,
      fieldErrors: {
        form: "Project not found in this workspace.",
      },
    };
  }

  const { task, notifications } = result.value;
  revalidateTask(task.id, task.targetId);
  if (!result.cached) {
    void dispatchPushForNotifications(notifications);
  }
  return { ok: true, data: task };
}

export async function updateTaskAction(
  raw: UpdateTaskInput,
): Promise<ActionResult<TaskWithRelations, keyof UpdateTaskInput>> {
  const session = await getCurrentSession();
  const parsed = updateTaskSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withIdempotency(
    {
      userId: session.userId,
      clientOpId: parsed.data.clientOpId,
      action: "updateTask",
    },
    (tx) =>
      updateTaskInTx(tx, {
        workspaceId: session.workspaceId,
        userId: session.userId,
        id: parsed.data.id,
        title: parsed.data.title,
        notes: parsed.data.notes ?? undefined,
        dueDate: parsed.data.dueDate ?? undefined,
        dueTime: parsed.data.dueTime ?? undefined,
      }),
  );

  if (!result.value) return { ok: false, fieldErrors: { form: "Task not found." } };

  revalidateTask(result.value.id, result.value.targetId);
  return { ok: true, data: result.value };
}

export async function updateTaskStatusAction(
  raw: UpdateTaskStatusInput,
): Promise<ActionResult<TaskWithRelations, keyof UpdateTaskStatusInput>> {
  const session = await getCurrentSession();
  const parsed = updateTaskStatusSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  // Permission gate: only assignees, the creator or admins may move a
  // task's status (see lib/tasks/permissions.ts).
  const gate = await prisma.task.findFirst({
    where: { id: parsed.data.id, workspaceId: session.workspaceId },
    select: {
      createdBy: true,
      assignees: { select: { userId: true } },
      target: { select: { teamId: true } },
    },
  });
  if (!gate) return { ok: false, fieldErrors: { form: "Task not found." } };
  let canManageAll = session.role === "admin";
  if (!canManageAll && gate.target.teamId) {
    canManageAll = await isTeamAdmin(prisma, {
      workspaceId: session.workspaceId,
      teamId: gate.target.teamId,
      userId: session.userId,
    });
  }
  const allowed = canChangeTaskStatus({
    userId: session.userId,
    assigneeUserIds: gate.assignees.map((a) => a.userId),
    createdBy: gate.createdBy,
    canManageAll,
  });
  if (!allowed) {
    return { ok: false, fieldErrors: { form: TASK_STATUS_FORBIDDEN_MESSAGE } };
  }

  const result = await withIdempotency<TaskMutationResult | null>(
    {
      userId: session.userId,
      clientOpId: parsed.data.clientOpId,
      action: "updateTaskStatus",
      serialize: stripNotifications,
    },
    (tx) =>
      updateTaskStatusInTx(tx, {
        workspaceId: session.workspaceId,
        userId: session.userId,
        id: parsed.data.id,
        status: parsed.data.status,
        blockedReason: parsed.data.blockedReason ?? null,
      }),
  );

  if (!result.value) return { ok: false, fieldErrors: { form: "Task not found." } };

  const { task, notifications } = result.value;
  revalidateTask(task.id, task.targetId);
  if (!result.cached) {
    void dispatchPushForNotifications(notifications);
  }
  return { ok: true, data: task };
}

export async function setTaskAssigneesAction(
  raw: SetTaskAssigneesInput,
): Promise<ActionResult<TaskWithRelations, keyof SetTaskAssigneesInput>> {
  const session = await getCurrentSession();
  const parsed = setTaskAssigneesSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withIdempotency<TaskMutationResult | null>(
    {
      userId: session.userId,
      clientOpId: parsed.data.clientOpId,
      action: "setTaskAssignees",
      serialize: stripNotifications,
    },
    (tx) =>
      setTaskAssigneesInTx(tx, {
        workspaceId: session.workspaceId,
        userId: session.userId,
        id: parsed.data.id,
        assigneeUserIds: parsed.data.assigneeUserIds,
      }),
  );

  if (!result.value) {
    return {
      ok: false,
      fieldErrors: { form: "Task not found in this workspace." },
    };
  }

  const { task, notifications } = result.value;
  revalidateTask(task.id, task.targetId);
  if (!result.cached) {
    void dispatchPushForNotifications(notifications);
  }
  return { ok: true, data: task };
}

export async function deleteTaskAction(
  raw: DeleteTaskInput,
): Promise<ActionResult<{ id: string }, keyof DeleteTaskInput>> {
  const session = await getCurrentSession();
  const parsed = deleteTaskSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fromZod(parsed.error) };

  const result = await withIdempotency<boolean>(
    {
      userId: session.userId,
      clientOpId: parsed.data.clientOpId,
      action: "deleteTask",
    },
    (tx) =>
      deleteTaskInTx(tx, {
        workspaceId: session.workspaceId,
        id: parsed.data.id,
      }),
  );

  if (!result.value) return { ok: false, fieldErrors: { form: "Task not found." } };

  revalidatePath("/");
  revalidatePath("/projects");
  return { ok: true, data: { id: parsed.data.id } };
}
