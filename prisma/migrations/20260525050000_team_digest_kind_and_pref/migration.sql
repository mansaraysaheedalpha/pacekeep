-- v2 restructure, team-digest phase.
--
-- Adds the enum value + preference column needed for the new
-- per-team weekly digest cron (/api/cron/team-digest). The digest
-- itself is a regular notification row with kind = 'team_digest'
-- and a structured payload (last-week completions, in-progress,
-- blocked, overdue, stalled owners, per-target progress).
--
-- Two additive changes, neither destructive:
--
--   1) New NotificationKind value 'team_digest'. ALTER TYPE … ADD
--      VALUE can't run inside a transaction, hence the standalone
--      statement and the IF NOT EXISTS guard.
--   2) NotificationPreferences gains notify_team_digest BOOLEAN
--      DEFAULT true. Default ON because team admins should hear about
--      their team's weekly state by default; opt-out lives on the
--      Preferences screen alongside the other notify_* toggles.

ALTER TYPE "notification_kind" ADD VALUE IF NOT EXISTS 'team_digest';

ALTER TABLE "notification_preferences"
  ADD COLUMN IF NOT EXISTS "notify_team_digest" BOOLEAN NOT NULL DEFAULT true;
