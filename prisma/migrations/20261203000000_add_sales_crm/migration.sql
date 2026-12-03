-- CreateEnum
CREATE TYPE "lead_stage" AS ENUM ('prospect', 'contacted', 'meeting', 'proposal', 'negotiation', 'won', 'lost');

-- CreateEnum
CREATE TYPE "lead_activity_kind" AS ENUM ('created', 'note', 'call', 'whatsapp', 'email', 'meeting', 'stage_changed', 'owner_changed');

-- CreateTable
CREATE TABLE "leads" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "contact_name" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "industry" TEXT,
    "source" TEXT,
    "stage" "lead_stage" NOT NULL DEFAULT 'prospect',
    "value" INTEGER,
    "owner_id" TEXT,
    "next_follow_up_on" DATE,
    "notes" TEXT,
    "lost_reason" TEXT,
    "closed_at" TIMESTAMP(3),
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_activity" (
    "id" TEXT NOT NULL,
    "lead_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT,
    "kind" "lead_activity_kind" NOT NULL,
    "body" TEXT,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_activity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "leads_workspace_id_stage_idx" ON "leads"("workspace_id", "stage");

-- CreateIndex
CREATE INDEX "leads_workspace_id_owner_id_idx" ON "leads"("workspace_id", "owner_id");

-- CreateIndex
CREATE INDEX "leads_workspace_id_next_follow_up_on_idx" ON "leads"("workspace_id", "next_follow_up_on");

-- CreateIndex
CREATE INDEX "lead_activity_lead_id_created_at_idx" ON "lead_activity"("lead_id", "created_at");

-- CreateIndex
CREATE INDEX "lead_activity_workspace_id_created_at_idx" ON "lead_activity"("workspace_id", "created_at");

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_activity" ADD CONSTRAINT "lead_activity_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_activity" ADD CONSTRAINT "lead_activity_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_activity" ADD CONSTRAINT "lead_activity_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

