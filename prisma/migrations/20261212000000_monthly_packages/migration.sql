-- Packages priced "per month" were created before billing existed, so they
-- default to one_off. Mark them monthly so proposal totals split correctly.
UPDATE "service_packages"
SET "billing" = 'monthly'
WHERE "billing" = 'one_off' AND "unit" ~* '^\s*(per\s+month|/\s*month|monthly)\s*$';
