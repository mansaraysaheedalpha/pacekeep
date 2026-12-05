-- AlterTable
ALTER TABLE "service_packages" ADD COLUMN     "billing" TEXT NOT NULL DEFAULT 'one_off',
ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'USD',
ADD COLUMN     "offer_group" TEXT,
ADD COLUMN     "offer_limit" INTEGER,
ADD COLUMN     "price_is_from" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "regular_after_months" INTEGER,
ADD COLUMN     "regular_price" INTEGER;

-- CreateTable
CREATE TABLE "proposals" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "lead_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "valid_until" DATE,
    "sections" JSONB NOT NULL,
    "sent_at" TIMESTAMP(3),
    "decided_at" TIMESTAMP(3),
    "decline_reason" TEXT,
    "share_token" TEXT,
    "share_enabled" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proposal_items" (
    "id" TEXT NOT NULL,
    "proposal_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "package_id" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "billing" TEXT NOT NULL DEFAULT 'one_off',
    "unit" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "list_price" INTEGER NOT NULL,
    "package_currency" TEXT NOT NULL,
    "rate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "price_is_from" BOOLEAN NOT NULL DEFAULT false,
    "offer_group" TEXT,
    "regular_price" INTEGER,
    "regular_after_months" INTEGER,
    "unit_price" INTEGER NOT NULL,
    "adjust_reason" TEXT,
    "approval" TEXT NOT NULL DEFAULT 'none',
    "approved_by_id" TEXT,
    "approved_at" TIMESTAMP(3),

    CONSTRAINT "proposal_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "proposals_share_token_key" ON "proposals"("share_token");

-- CreateIndex
CREATE INDEX "proposals_lead_id_idx" ON "proposals"("lead_id");

-- CreateIndex
CREATE INDEX "proposals_workspace_id_status_idx" ON "proposals"("workspace_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "proposals_workspace_id_number_version_key" ON "proposals"("workspace_id", "number", "version");

-- CreateIndex
CREATE INDEX "proposal_items_proposal_id_idx" ON "proposal_items"("proposal_id");

-- AddForeignKey
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_items" ADD CONSTRAINT "proposal_items_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "proposals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

