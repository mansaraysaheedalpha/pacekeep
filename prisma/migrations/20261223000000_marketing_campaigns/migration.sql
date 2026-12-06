-- CreateEnum
CREATE TYPE "campaign_status" AS ENUM ('draft', 'planned', 'active', 'paused', 'completed', 'archived');

-- CreateEnum
CREATE TYPE "touchpoint_kind" AS ENUM ('website_enquiry', 'booking', 'manual');

-- CreateEnum
CREATE TYPE "touchpoint_evidence" AS ENUM ('verified', 'utm_only', 'self_reported', 'manual');

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "attributed_campaign_id" TEXT,
ADD COLUMN     "attribution_locked_at" TIMESTAMP(3),
ADD COLUMN     "attribution_note" TEXT,
ADD COLUMN     "first_touchpoint_id" TEXT,
ADD COLUMN     "last_touchpoint_id" TEXT,
ADD COLUMN     "self_reported_source" TEXT;

-- CreateTable
CREATE TABLE "campaigns" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "status" "campaign_status" NOT NULL DEFAULT 'draft',
    "starts_on" DATE,
    "ends_on" DATE,
    "owner_id" TEXT NOT NULL,
    "target_id" TEXT,
    "budget_amount" INTEGER,
    "budget_currency" TEXT,
    "audience" TEXT,
    "message" TEXT,
    "offer" TEXT,
    "call_to_action" TEXT,
    "success_measure" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_links" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "destination_url" TEXT NOT NULL,
    "utm_source" TEXT NOT NULL,
    "utm_medium" TEXT NOT NULL,
    "utm_campaign" TEXT NOT NULL,
    "utm_content" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "touchpoints" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "lead_id" TEXT NOT NULL,
    "campaign_id" TEXT,
    "campaign_link_id" TEXT,
    "kind" "touchpoint_kind" NOT NULL,
    "channel" TEXT,
    "utm_source" TEXT,
    "utm_medium" TEXT,
    "utm_campaign" TEXT,
    "utm_content" TEXT,
    "utm_term" TEXT,
    "landing_url" TEXT,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "inbound_lead_id" TEXT,
    "evidence" "touchpoint_evidence",
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "touchpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attribution_changes" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "lead_id" TEXT NOT NULL,
    "from_campaign_id" TEXT,
    "to_campaign_id" TEXT,
    "changed_by" TEXT,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attribution_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "campaigns_workspace_id_status_idx" ON "campaigns"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "campaign_links_workspace_id_campaign_id_idx" ON "campaign_links"("workspace_id", "campaign_id");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_links_workspace_id_code_key" ON "campaign_links"("workspace_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "touchpoints_inbound_lead_id_key" ON "touchpoints"("inbound_lead_id");

-- CreateIndex
CREATE INDEX "touchpoints_workspace_id_kind_occurred_at_idx" ON "touchpoints"("workspace_id", "kind", "occurred_at");

-- CreateIndex
CREATE INDEX "touchpoints_workspace_id_campaign_id_idx" ON "touchpoints"("workspace_id", "campaign_id");

-- CreateIndex
CREATE INDEX "touchpoints_workspace_id_campaign_link_id_idx" ON "touchpoints"("workspace_id", "campaign_link_id");

-- CreateIndex
CREATE INDEX "touchpoints_lead_id_idx" ON "touchpoints"("lead_id");

-- CreateIndex
CREATE INDEX "attribution_changes_workspace_id_lead_id_created_at_idx" ON "attribution_changes"("workspace_id", "lead_id", "created_at");

-- CreateIndex
CREATE INDEX "leads_workspace_id_attributed_campaign_id_idx" ON "leads"("workspace_id", "attributed_campaign_id");

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_first_touchpoint_id_fkey" FOREIGN KEY ("first_touchpoint_id") REFERENCES "touchpoints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_last_touchpoint_id_fkey" FOREIGN KEY ("last_touchpoint_id") REFERENCES "touchpoints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_attributed_campaign_id_fkey" FOREIGN KEY ("attributed_campaign_id") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_target_id_fkey" FOREIGN KEY ("target_id") REFERENCES "targets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_links" ADD CONSTRAINT "campaign_links_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_links" ADD CONSTRAINT "campaign_links_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_links" ADD CONSTRAINT "campaign_links_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "touchpoints" ADD CONSTRAINT "touchpoints_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "touchpoints" ADD CONSTRAINT "touchpoints_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "touchpoints" ADD CONSTRAINT "touchpoints_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "touchpoints" ADD CONSTRAINT "touchpoints_campaign_link_id_fkey" FOREIGN KEY ("campaign_link_id") REFERENCES "campaign_links"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "touchpoints" ADD CONSTRAINT "touchpoints_inbound_lead_id_fkey" FOREIGN KEY ("inbound_lead_id") REFERENCES "inbound_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "touchpoints" ADD CONSTRAINT "touchpoints_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attribution_changes" ADD CONSTRAINT "attribution_changes_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attribution_changes" ADD CONSTRAINT "attribution_changes_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attribution_changes" ADD CONSTRAINT "attribution_changes_from_campaign_id_fkey" FOREIGN KEY ("from_campaign_id") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attribution_changes" ADD CONSTRAINT "attribution_changes_to_campaign_id_fkey" FOREIGN KEY ("to_campaign_id") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attribution_changes" ADD CONSTRAINT "attribution_changes_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
