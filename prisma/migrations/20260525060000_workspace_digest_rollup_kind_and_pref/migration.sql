-- v2 restructure, workspace-admin rollup phase.
--
-- Adds the enum value + preference column for the new
-- workspace-admin rollup digest. The rollup bundles every team in a
-- workspace into one notification per Monday — separate from the
-- per-team digest (`team_digest`) which goes to team admins only.
--
-- Default OFF: workspace admins opt in from the Preferences screen.
-- Avoids notification fatigue for admins who are already in the team
-- admin loop and don't need a duplicate roll-up.
--
-- Two additive changes, neither destructive.

ALTER TYPE "notification_kind" ADD VALUE IF NOT EXISTS 'workspace_digest_rollup';

ALTER TABLE "notification_preferences"
  ADD COLUMN IF NOT EXISTS "notify_workspace_digest_rollup" BOOLEAN NOT NULL DEFAULT false;
