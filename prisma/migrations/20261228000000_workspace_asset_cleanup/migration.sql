BEGIN;

-- DropForeignKey
ALTER TABLE "marketing_assets" DROP CONSTRAINT "marketing_assets_workspace_id_fkey";

-- CreateTable
CREATE TABLE "marketing_asset_deletions" (
    "object_key" TEXT NOT NULL,
    "retry_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketing_asset_deletions_pkey" PRIMARY KEY ("object_key")
);

-- CreateIndex
CREATE INDEX "marketing_asset_deletions_retry_at_object_key_idx" ON "marketing_asset_deletions"("retry_at", "object_key");

-- AddForeignKey
ALTER TABLE "marketing_assets" ADD CONSTRAINT "marketing_assets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A workspace cascade also removes the version links. Check them at commit so
-- the order of the two cascades cannot block the workspace deletion.
ALTER TABLE "marketing_version_assets"
    ALTER CONSTRAINT "marketing_version_assets_asset_id_fkey" DEFERRABLE INITIALLY DEFERRED;

-- The outbox insert commits with the asset deletion, including workspace cascades.
-- Wait out any still-valid upload URL before deleting its object.
CREATE FUNCTION queue_marketing_asset_deletion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO "marketing_asset_deletions" ("object_key", "retry_at")
    VALUES (OLD."object_key", (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '1 hour')
    ON CONFLICT ("object_key") DO NOTHING;
    RETURN OLD;
END;
$$;

CREATE TRIGGER "marketing_assets_queue_deletion"
AFTER DELETE ON "marketing_assets"
FOR EACH ROW EXECUTE FUNCTION queue_marketing_asset_deletion();

COMMIT;
