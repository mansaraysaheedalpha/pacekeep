-- v2 restructure, follow-up.
--
-- Adds the enum values needed to fan-out notifications for the new Task
-- shape and to tombstone task hard-deletes for L3 delta sync. No new
-- tables, no new columns, no data changes.
--
-- Notes:
--   • Postgres ALTER TYPE … ADD VALUE cannot run inside a transaction
--     block, so each ADD VALUE is its own statement and Prisma's runner
--     applies them outside an implicit transaction. IF NOT EXISTS makes
--     each statement individually idempotent.
--   • Notification.kind stays as a single column; task notifications
--     reuse the existing notify_target_* preference columns for now
--     (target_assigned ↔ task_assigned, target_completed_by_other ↔
--     task_completed_by_other). Splitting the preferences is a later
--     migration if real users want independent toggles.
--   • Notification's foreign keys to target_id / plan_id stay nullable
--     and untouched. The task id rides in the JSON payload (under
--     `taskId`) rather than as a new FK column — kept additive so the
--     existing partial unique indexes for due_soon / overdue dedupe
--     remain valid as written.

ALTER TYPE "notification_kind" ADD VALUE IF NOT EXISTS 'task_assigned';
ALTER TYPE "notification_kind" ADD VALUE IF NOT EXISTS 'task_due_soon';
ALTER TYPE "notification_kind" ADD VALUE IF NOT EXISTS 'task_overdue';
ALTER TYPE "notification_kind" ADD VALUE IF NOT EXISTS 'task_completed_by_other';

ALTER TYPE "tombstone_entity_type" ADD VALUE IF NOT EXISTS 'task';
