-- CreateEnum
CREATE TYPE "marketing_plan_status" AS ENUM ('draft', 'active', 'completed', 'archived');

-- AlterTable
ALTER TABLE "campaigns" ADD COLUMN     "marketing_plan_id" TEXT;

-- CreateTable
CREATE TABLE "marketing_plans" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "status" "marketing_plan_status" NOT NULL DEFAULT 'draft',
    "objectives" TEXT NOT NULL,
    "positioning" TEXT NOT NULL,
    "channels" TEXT[],
    "budget_amount" INTEGER,
    "budget_currency" TEXT,
    "owner_id" TEXT NOT NULL,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketing_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_plan_projects" (
    "plan_id" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,

    CONSTRAINT "marketing_plan_projects_pkey" PRIMARY KEY ("plan_id","target_id")
);

-- CreateTable
CREATE TABLE "audiences" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "industries" TEXT[],
    "business_size" TEXT NOT NULL,
    "locations" TEXT[],
    "decision_maker" TEXT NOT NULL,
    "needs" TEXT NOT NULL,
    "notes" TEXT NOT NULL,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "audiences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_audiences" (
    "campaign_id" TEXT NOT NULL,
    "audience_id" TEXT NOT NULL,

    CONSTRAINT "campaign_audiences_pkey" PRIMARY KEY ("campaign_id","audience_id")
);

-- CreateIndex
CREATE INDEX "marketing_plans_workspace_id_status_idx" ON "marketing_plans"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "marketing_plan_projects_target_id_idx" ON "marketing_plan_projects"("target_id");

-- CreateIndex
CREATE INDEX "audiences_workspace_id_archived_at_idx" ON "audiences"("workspace_id", "archived_at");

-- CreateIndex
CREATE INDEX "campaign_audiences_audience_id_idx" ON "campaign_audiences"("audience_id");

-- CreateIndex
CREATE INDEX "campaigns_workspace_id_marketing_plan_id_idx" ON "campaigns"("workspace_id", "marketing_plan_id");

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_marketing_plan_id_fkey" FOREIGN KEY ("marketing_plan_id") REFERENCES "marketing_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_plans" ADD CONSTRAINT "marketing_plans_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_plans" ADD CONSTRAINT "marketing_plans_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_plans" ADD CONSTRAINT "marketing_plans_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_plan_projects" ADD CONSTRAINT "marketing_plan_projects_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "marketing_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_plan_projects" ADD CONSTRAINT "marketing_plan_projects_target_id_fkey" FOREIGN KEY ("target_id") REFERENCES "targets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audiences" ADD CONSTRAINT "audiences_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_audiences" ADD CONSTRAINT "campaign_audiences_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_audiences" ADD CONSTRAINT "campaign_audiences_audience_id_fkey" FOREIGN KEY ("audience_id") REFERENCES "audiences"("id") ON DELETE CASCADE ON UPDATE CASCADE;
