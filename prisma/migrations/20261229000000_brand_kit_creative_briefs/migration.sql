-- CreateEnum
CREATE TYPE "MarketingBrandFileRole" AS ENUM ('primary', 'secondary', 'icon', 'light', 'dark', 'other');

-- CreateEnum
CREATE TYPE "CreativeBriefStatus" AS ENUM ('draft', 'ready', 'in_progress', 'delivered', 'accepted', 'changes_requested');

-- CreateEnum
CREATE TYPE "CreativeBriefAssetKind" AS ENUM ('reference', 'deliverable');

-- AlterEnum
ALTER TYPE "notification_kind" ADD VALUE 'creative_brief_status';

-- AlterTable
ALTER TABLE "notification_preferences" ADD COLUMN     "notify_creative_brief_status" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "marketing_brand_kits" (
    "workspace_id" TEXT NOT NULL,
    "rules" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketing_brand_kits_pkey" PRIMARY KEY ("workspace_id")
);

-- CreateTable
CREATE TABLE "marketing_brand_files" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "role" "MarketingBrandFileRole" NOT NULL,
    "usage" TEXT NOT NULL,

    CONSTRAINT "marketing_brand_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "creative_briefs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "campaign_id" TEXT,
    "audience_id" TEXT,
    "content_id" TEXT,
    "objective" TEXT NOT NULL,
    "key_message" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "specs" JSONB NOT NULL,
    "logo_required" BOOLEAN NOT NULL,
    "call_to_action" TEXT NOT NULL,
    "link" TEXT,
    "reference_urls" TEXT[],
    "brand_snapshot" JSONB,
    "deadline" DATE NOT NULL,
    "owner_id" TEXT NOT NULL,
    "assignee_id" TEXT,
    "status" "CreativeBriefStatus" NOT NULL DEFAULT 'draft',
    "accepted_asset_id" TEXT,
    "accepted_at" TIMESTAMP(3),
    "delivery_round" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "creative_briefs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "creative_brief_assets" (
    "brief_id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "kind" "CreativeBriefAssetKind" NOT NULL,
    "round" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "creative_brief_assets_pkey" PRIMARY KEY ("brief_id","asset_id","kind","round")
);

-- CreateIndex
CREATE INDEX "marketing_brand_files_workspace_id_idx" ON "marketing_brand_files"("workspace_id");

-- CreateIndex
CREATE INDEX "marketing_brand_files_asset_id_idx" ON "marketing_brand_files"("asset_id");

-- CreateIndex
CREATE INDEX "creative_briefs_workspace_id_status_deadline_idx" ON "creative_briefs"("workspace_id", "status", "deadline");

-- CreateIndex
CREATE INDEX "creative_briefs_campaign_id_idx" ON "creative_briefs"("campaign_id");

-- CreateIndex
CREATE INDEX "creative_briefs_audience_id_idx" ON "creative_briefs"("audience_id");

-- CreateIndex
CREATE INDEX "creative_briefs_content_id_idx" ON "creative_briefs"("content_id");

-- CreateIndex
CREATE INDEX "creative_briefs_accepted_asset_id_idx" ON "creative_briefs"("accepted_asset_id");

-- CreateIndex
CREATE INDEX "creative_brief_assets_asset_id_idx" ON "creative_brief_assets"("asset_id");

-- AddForeignKey
ALTER TABLE "marketing_brand_kits" ADD CONSTRAINT "marketing_brand_kits_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_brand_files" ADD CONSTRAINT "marketing_brand_files_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "marketing_brand_kits"("workspace_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_brand_files" ADD CONSTRAINT "marketing_brand_files_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "marketing_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creative_briefs" ADD CONSTRAINT "creative_briefs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creative_briefs" ADD CONSTRAINT "creative_briefs_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creative_briefs" ADD CONSTRAINT "creative_briefs_audience_id_fkey" FOREIGN KEY ("audience_id") REFERENCES "audiences"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creative_briefs" ADD CONSTRAINT "creative_briefs_content_id_fkey" FOREIGN KEY ("content_id") REFERENCES "marketing_content"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creative_briefs" ADD CONSTRAINT "creative_briefs_accepted_asset_id_fkey" FOREIGN KEY ("accepted_asset_id") REFERENCES "marketing_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creative_brief_assets" ADD CONSTRAINT "creative_brief_assets_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "creative_briefs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creative_brief_assets" ADD CONSTRAINT "creative_brief_assets_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "marketing_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
