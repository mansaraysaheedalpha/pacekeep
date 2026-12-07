-- CreateEnum
CREATE TYPE "marketing_asset_status" AS ENUM ('uploading', 'ready', 'failed', 'deleting');

-- CreateTable
CREATE TABLE "marketing_assets" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "object_key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "status" "marketing_asset_status" NOT NULL DEFAULT 'uploading',
    "uploaded_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_version_assets" (
    "version_id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,

    CONSTRAINT "marketing_version_assets_pkey" PRIMARY KEY ("version_id","asset_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "marketing_assets_object_key_key" ON "marketing_assets"("object_key");

-- CreateIndex
CREATE INDEX "marketing_assets_workspace_id_created_at_idx" ON "marketing_assets"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "marketing_version_assets_asset_id_idx" ON "marketing_version_assets"("asset_id");

-- AddForeignKey
ALTER TABLE "marketing_assets" ADD CONSTRAINT "marketing_assets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_version_assets" ADD CONSTRAINT "marketing_version_assets_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "marketing_content_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_version_assets" ADD CONSTRAINT "marketing_version_assets_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "marketing_assets"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
