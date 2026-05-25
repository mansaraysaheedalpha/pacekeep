-- v2 restructure, cron-extension phase.
--
-- Adds the structural pieces needed so the daily cron can mint per-task
-- "due tomorrow" / "overdue" notifications with the same dedupe contract
-- that v1 target notifications already have.
--
-- Three things:
--   1) notifications.task_id — nullable FK to tasks. Supersedes the
--      `payload.taskId` storage that the additive task_* kinds were
--      using. Nullable so existing target_* rows (and rows that
--      reference a target rather than a task) are unaffected.
--   2) Per-(user, task) partial unique indexes for task_due_soon and
--      task_overdue — same shape as the target dedupe indexes
--      established in migration 20260521000000.
--   3) ON DELETE SET NULL — a deleted task removes the link but
--      preserves the notification row in the inbox.
--
-- Non-destructive: no existing rows are touched. The task_id column
-- defaults to NULL for everyone.

ALTER TABLE "notifications" ADD COLUMN "task_id" TEXT;

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_task_id_fkey"
  FOREIGN KEY ("task_id") REFERENCES "tasks"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Per-(user, task) dedupe. A user shouldn't get two "due tomorrow"
-- notifications for the same task in one cron run, or two "overdue"
-- ones across re-runs of the same day.
CREATE UNIQUE INDEX "notifications_dedupe_task_due_soon"
  ON "notifications" ("user_id", "task_id")
  WHERE "kind" = 'task_due_soon' AND "task_id" IS NOT NULL;

CREATE UNIQUE INDEX "notifications_dedupe_task_overdue"
  ON "notifications" ("user_id", "task_id")
  WHERE "kind" = 'task_overdue' AND "task_id" IS NOT NULL;
