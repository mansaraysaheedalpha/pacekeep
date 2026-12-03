-- Daily dedupe for lead reminders: at most one per (user, kind, lead,
-- day), so a retried cron run doesn't double-notify. Separate migration
-- because Postgres can't use enum values added in the same transaction.
CREATE UNIQUE INDEX "notifications_dedupe_lead_reminders"
  ON "notifications" ("user_id", "kind", ("payload"->>'leadId'), (("created_at")::date))
  WHERE "kind" IN ('lead_follow_up_due', 'lead_stale');
