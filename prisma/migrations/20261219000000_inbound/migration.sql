-- AlterEnum
ALTER TYPE "notification_kind" ADD VALUE 'website_enquiry';

-- CreateTable
CREATE TABLE "inbound_keys" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Website',
    "key_hash" TEXT NOT NULL,
    "key_prefix" TEXT NOT NULL,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "inbound_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbound_leads" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'website',
    "external_id" TEXT NOT NULL,
    "lead_id" TEXT,
    "duplicate" BOOLEAN NOT NULL DEFAULT false,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbound_leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbound_settings" (
    "workspace_id" TEXT NOT NULL,
    "default_owner_id" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbound_settings_pkey" PRIMARY KEY ("workspace_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "inbound_keys_key_hash_key" ON "inbound_keys"("key_hash");

-- CreateIndex
CREATE INDEX "inbound_keys_workspace_id_revoked_at_idx" ON "inbound_keys"("workspace_id", "revoked_at");

-- CreateIndex
CREATE INDEX "inbound_leads_workspace_id_received_at_idx" ON "inbound_leads"("workspace_id", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "inbound_leads_workspace_id_source_external_id_key" ON "inbound_leads"("workspace_id", "source", "external_id");

-- AddForeignKey
ALTER TABLE "inbound_keys" ADD CONSTRAINT "inbound_keys_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbound_keys" ADD CONSTRAINT "inbound_keys_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbound_leads" ADD CONSTRAINT "inbound_leads_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbound_leads" ADD CONSTRAINT "inbound_leads_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbound_settings" ADD CONSTRAINT "inbound_settings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbound_settings" ADD CONSTRAINT "inbound_settings_default_owner_id_fkey" FOREIGN KEY ("default_owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

