-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN     "marketing_publishing_paused" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "workspace_members" ADD COLUMN     "can_publish_marketing" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "marketing_content" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" TEXT,
    "author_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_content_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_content_versions" (
    "id" TEXT NOT NULL,
    "content_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_content_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_publications" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "content_id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "destination_account_id" TEXT NOT NULL,
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "submitted" BOOLEAN NOT NULL DEFAULT false,
    "published_url" TEXT,
    "published_at" TIMESTAMP(3),
    "published_by" TEXT,

    CONSTRAINT "marketing_publications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_approvals" (
    "id" TEXT NOT NULL,
    "publication_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "version_id" TEXT NOT NULL,
    "destination_account_id" TEXT NOT NULL,
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "approved" BOOLEAN NOT NULL,
    "reviewer_id" TEXT NOT NULL,
    "decided_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "marketing_content_workspace_id_created_at_idx" ON "marketing_content"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_content_versions_content_id_number_key" ON "marketing_content_versions"("content_id", "number");

-- CreateIndex
CREATE INDEX "marketing_publications_workspace_id_scheduled_at_idx" ON "marketing_publications"("workspace_id", "scheduled_at");

-- CreateIndex
CREATE INDEX "marketing_publications_content_id_idx" ON "marketing_publications"("content_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_approvals_publication_id_revision_key" ON "marketing_approvals"("publication_id", "revision");

-- AddForeignKey
ALTER TABLE "marketing_content" ADD CONSTRAINT "marketing_content_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_content" ADD CONSTRAINT "marketing_content_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_content_versions" ADD CONSTRAINT "marketing_content_versions_content_id_fkey" FOREIGN KEY ("content_id") REFERENCES "marketing_content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_publications" ADD CONSTRAINT "marketing_publications_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_publications" ADD CONSTRAINT "marketing_publications_content_id_fkey" FOREIGN KEY ("content_id") REFERENCES "marketing_content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_publications" ADD CONSTRAINT "marketing_publications_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "marketing_content_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_approvals" ADD CONSTRAINT "marketing_approvals_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "marketing_publications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
