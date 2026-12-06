-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN     "default_currency" TEXT NOT NULL DEFAULT 'USD';

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "blocked_reason" TEXT;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "accepted_currency" TEXT,
ADD COLUMN     "accepted_from" TEXT,
ADD COLUMN     "accepted_value" INTEGER;


-- Backfill: won leads with an accepted proposal record its value as accepted
-- (one-off total plus one month of recurring), from the latest decision.
UPDATE "leads" l
SET "accepted_value" = p.total,
    "accepted_currency" = p.currency,
    "accepted_from" = 'Proposal P-' || lpad(p.number::text, 4, '0') || CASE WHEN p.version > 1 THEN ' v' || p.version ELSE '' END
FROM (
  SELECT DISTINCT ON (pr."lead_id") pr."lead_id", pr."currency", pr."number", pr."version",
         COALESCE((SELECT SUM(i."quantity" * i."unit_price") FROM "proposal_items" i WHERE i."proposal_id" = pr."id"), 0)::int AS total
  FROM "proposals" pr
  WHERE pr."status" = 'accepted'
  ORDER BY pr."lead_id", pr."decided_at" DESC NULLS LAST
) p
WHERE l."id" = p."lead_id" AND l."stage" = 'won' AND l."accepted_value" IS NULL;
