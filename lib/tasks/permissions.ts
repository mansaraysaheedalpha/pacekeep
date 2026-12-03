// Who may change a task's status.
//
// Accountability rule: the people doing the work own its status.
//   • any assignee of the task
//   • the task's creator (who usually set it up and assigned it)
//   • a workspace admin, or a team_admin of the target's team
//     (`canManageAll`)
//   • anyone, when the task has no assignees yet — otherwise nobody
//     could pick up and progress unassigned work
//
// Pure function so the server action and the UI share one rule.
export function canChangeTaskStatus(params: {
  userId: string;
  assigneeUserIds: string[];
  createdBy: string | null;
  canManageAll: boolean;
}): boolean {
  const { userId, assigneeUserIds, createdBy, canManageAll } = params;
  if (canManageAll) return true;
  if (assigneeUserIds.length === 0) return true;
  if (createdBy === userId) return true;
  return assigneeUserIds.includes(userId);
}

export const TASK_STATUS_FORBIDDEN_MESSAGE =
  "Only this task's assignees, its creator or an admin can change its status.";
