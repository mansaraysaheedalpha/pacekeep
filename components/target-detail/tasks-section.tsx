"use client";

import { useMemo, useState } from "react";
import { ListTodo, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ClientMember } from "@/components/current-plan/types";
import { useLocalTasksForTarget } from "@/lib/local/hooks";
import type { LocalTask } from "@/lib/local/types";
import type { ClientTask } from "./types";
import { NewTaskSheet } from "./new-task-sheet";
import { TaskRow } from "./task-row";

// Tasks section on the target detail page. Lists every task under the
// target with a quick-completion toggle, an assignee chip, and a
// kebab for reassign / set-status / delete. Ordered: active first
// (sorted by due-date / created-at), then done at the bottom.
//
// Source: server-rendered initialTasks. Mutations go through
// dispatchMutation (L2 queue) and the screen calls router.refresh()
// on apply, which reloads this prop. Optimistic UI for task
// mutations will land when the L3 local store learns about tasks.

export function TasksSection({
  initialTasks,
  members,
  currentUserId,
  workspaceId,
  targetId,
  readOnly = false,
  canManageAllTasks = false,
}: {
  initialTasks: ClientTask[];
  members: ClientMember[];
  currentUserId: string;
  workspaceId: string;
  targetId: string;
  readOnly?: boolean;
  canManageAllTasks?: boolean;
}) {
  const [newOpen, setNewOpen] = useState(false);

  // L3: source of truth for this list is the IndexedDB local store.
  // The server-rendered initialTasks seed first paint; from then on,
  // the L2 dispatcher's predicted-apply writes to the local store and
  // the hook re-renders us automatically. router.refresh() reloads
  // the seed, which feeds back in via the initial-load race guard.
  const tasks = useLocalTasksForTarget(targetId, initialTasks);

  const { active, done } = useMemo(() => {
    const a: LocalTask[] = [];
    const d: LocalTask[] = [];
    for (const t of tasks) {
      if (t.status === "done") d.push(t);
      else a.push(t);
    }
    // Active: due-date asc (nulls last), then createdAt asc.
    a.sort((x, y) => {
      const xd = x.dueDate ? new Date(x.dueDate).getTime() : Infinity;
      const yd = y.dueDate ? new Date(y.dueDate).getTime() : Infinity;
      if (xd !== yd) return xd - yd;
      return (
        new Date(x.createdAt).getTime() - new Date(y.createdAt).getTime()
      );
    });
    // Done: most-recently completed first.
    d.sort((x, y) => {
      const xc = x.completedAt ? new Date(x.completedAt).getTime() : 0;
      const yc = y.completedAt ? new Date(y.completedAt).getTime() : 0;
      return yc - xc;
    });
    return { active: a, done: d };
  }, [tasks]);

  const total = tasks.length;
  const doneCount = done.length;

  return (
    <section className="mt-6 px-5">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
          Tasks
        </h3>
        {total > 0 ? (
          <span className="text-xs text-gray-500">
            {doneCount} of {total} done
          </span>
        ) : null}
      </div>

      {total === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white px-4 py-6 text-center">
          <ListTodo className="mx-auto h-5 w-5 text-gray-400" />
          <p className="mt-2 text-sm font-medium text-gray-900">
            No tasks yet
          </p>
          <p className="mt-0.5 text-xs text-gray-500">
            {readOnly
              ? "This project has no tasks."
              : "Break the project into small steps you can assign and tick off."}
          </p>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          {active.map((t, i) => (
            <div
              key={t.id}
              className={cn(i !== 0 && "border-t border-gray-100")}
            >
              <TaskRow
                task={t}
                members={members}
                currentUserId={currentUserId}
                workspaceId={workspaceId}
                readOnly={readOnly}
                canManageAllTasks={canManageAllTasks}
              />
            </div>
          ))}
          {done.length > 0 && active.length > 0 ? (
            <li className="border-t border-gray-100 bg-gray-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Done
            </li>
          ) : null}
          {done.map((t, i) => (
            <div
              key={t.id}
              className={cn(
                (i !== 0 || active.length > 0) && "border-t border-gray-100",
              )}
            >
              <TaskRow
                task={t}
                members={members}
                currentUserId={currentUserId}
                workspaceId={workspaceId}
                readOnly={readOnly}
                canManageAllTasks={canManageAllTasks}
              />
            </div>
          ))}
        </ul>
      )}

      {readOnly ? null : (
        <div className="mt-3">
          <Button size="md" onClick={() => setNewOpen(true)}>
            <Plus className="mr-1 h-4 w-4" />
            New task
          </Button>
        </div>
      )}

      {readOnly ? null : (
        <NewTaskSheet
          open={newOpen}
          onClose={() => setNewOpen(false)}
          targetId={targetId}
          workspaceId={workspaceId}
          currentUserId={currentUserId}
          members={members}
        />
      )}
    </section>
  );
}
