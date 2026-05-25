-- v2 restructure, write-path phase.
--
-- Drops the NOT NULL constraint on targets.plan_id so v2 targets — which
-- attach to a Team plus an explicit cadence + date window instead of a
-- monthly Plan — can be created with plan_id NULL.
--
-- v1 targets retain plan_id; the read paths and the existing Plan model
-- continue to work unchanged. The `plans` table is NOT being dropped in
-- this migration. Removing Plan entirely is a separate teardown step
-- once no code reads from it.
--
-- The application layer (lib/zod-schemas.ts + queries/targets.ts) is
-- responsible for enforcing the new invariant: every target must have
-- either plan_id (v1) OR (team_id + cadence + starts_on + ends_on) (v2).
-- Encoding that as a CHECK constraint is appealing but premature — the
-- transition will surface edge cases that are easier to fix in TS than
-- in SQL.

ALTER TABLE "targets" ALTER COLUMN "plan_id" DROP NOT NULL;
