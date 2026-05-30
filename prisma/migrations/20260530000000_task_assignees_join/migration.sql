-- v2 multi-assignee: replace Task.assignee_user_id (singular) with a
-- TaskAssignee join table (many-to-many between Task and User).
--
-- Rationale: a single task often involves multiple people in this
-- workspace shape. The singular FK forced an artificial "primary"
-- assignment and made notification fan-out incomplete (only the one
-- assignee got pinged on changes). The join table lets every assignee
-- be a first-class participant and lets the assigned-by metadata stay
-- per-assignee.
--
-- Migration steps:
--   1. Create task_assignees with PK (task_id, user_id) so the same
--      user can't be added to the same task twice.
--   2. Backfill from existing tasks.assignee_user_id so no in-flight
--      work loses its assignee mid-deploy.
--   3. Drop the old FK + indexes + column on tasks.
--
-- Cascade choices:
--   * task FK    → CASCADE   — when a task is deleted, drop its links.
--   * workspace  → CASCADE   — same tenant lifetime as everything else.
--   * user       → CASCADE   — when a user is hard-deleted (rare),
--                              their assignments go with them.
--   * assigned_by → SET NULL — keep the row even if the assigning
--                              admin's account is later removed.

CREATE TABLE "task_assignees" (
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "assigned_by" TEXT,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_assignees_pkey" PRIMARY KEY ("task_id", "user_id")
);

CREATE INDEX "task_assignees_user_id_idx" ON "task_assignees"("user_id");
CREATE INDEX "task_assignees_workspace_id_user_id_idx" ON "task_assignees"("workspace_id", "user_id");
CREATE INDEX "task_assignees_workspace_id_idx" ON "task_assignees"("workspace_id");

ALTER TABLE "task_assignees"
  ADD CONSTRAINT "task_assignees_task_id_fkey"
  FOREIGN KEY ("task_id") REFERENCES "tasks"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "task_assignees"
  ADD CONSTRAINT "task_assignees_workspace_id_fkey"
  FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "task_assignees"
  ADD CONSTRAINT "task_assignees_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "task_assignees"
  ADD CONSTRAINT "task_assignees_assigned_by_fkey"
  FOREIGN KEY ("assigned_by") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: for every task with a singular assignee, mint a join row.
-- COALESCE on updated_at so the assigned_at column has a useful
-- timestamp rather than the migration's NOW().
INSERT INTO "task_assignees" ("task_id", "workspace_id", "user_id", "assigned_at")
SELECT "id", "workspace_id", "assignee_user_id",
       COALESCE("updated_at", CURRENT_TIMESTAMP)
FROM "tasks"
WHERE "assignee_user_id" IS NOT NULL;

-- Drop the old singular column + its indexes + FK.
DROP INDEX IF EXISTS "tasks_assignee_user_id_idx";
DROP INDEX IF EXISTS "tasks_workspace_id_assignee_user_id_status_idx";
ALTER TABLE "tasks" DROP CONSTRAINT IF EXISTS "tasks_assignee_user_id_fkey";
ALTER TABLE "tasks" DROP COLUMN IF EXISTS "assignee_user_id";
