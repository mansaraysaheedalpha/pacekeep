-- v2 cleanup: drop Target.owner_user_id and Target.due_date.
--
-- Rationale (RESTRUCTURE.md addendum):
--   - Targets are team-owned. An individual ownerUserId duplicates the
--     team's collective ownership and forces a meaningless "Unassigned"
--     state. Individual accountability belongs at the Task level via
--     Task.assignee_user_id, which is unchanged.
--   - Targets carry an explicit cadence + (starts_on, ends_on). The
--     separate due_date duplicated ends_on for v2 targets and was
--     vestigial for v1 plan-scoped ones. Tasks keep their own due_date
--     for sub-target deadlines.
--
-- Notifications referencing the dropped owner field (target_assigned,
-- target_due_soon, target_overdue) keep their enum values for backward
-- compatibility with already-minted rows; new mints stop using
-- target_assigned, and target_due_soon / target_overdue switch to
-- ends_on as the date source at the cron layer (no schema change
-- needed since both kinds were already referencing the target as a
-- whole).
--
-- The user has confirmed that data loss is acceptable: no production
-- usage outside the founder's own testing, and the cleanup is the goal.

-- Drop the partial unique indexes that referenced owner_user_id only via
-- the targets table — none currently do, but the FK index does.
DROP INDEX IF EXISTS "targets_owner_user_id_idx";

-- Drop the foreign key on owner_user_id before dropping the column.
ALTER TABLE "targets" DROP CONSTRAINT IF EXISTS "targets_owner_user_id_fkey";

-- Drop the columns.
ALTER TABLE "targets" DROP COLUMN IF EXISTS "owner_user_id";
ALTER TABLE "targets" DROP COLUMN IF EXISTS "due_date";
