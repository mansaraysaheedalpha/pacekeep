-- CreateEnum
CREATE TYPE "marketing_meta_platform" AS ENUM ('facebook', 'instagram');

-- CreateTable
CREATE TABLE "marketing_meta_accounts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "platform" "marketing_meta_platform" NOT NULL,
    "remote_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "encrypted_token" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketing_meta_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_meta_publication_attempts" (
    "publication_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publisher_id" TEXT NOT NULL,
    "remote_post_id" TEXT,
    "remote_container_id" TEXT,
    "can_resume_preparation" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "marketing_meta_publication_attempts_pkey" PRIMARY KEY ("publication_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "marketing_meta_accounts_workspace_id_platform_remote_id_key" ON "marketing_meta_accounts"("workspace_id", "platform", "remote_id");

-- AddForeignKey
ALTER TABLE "marketing_meta_accounts" ADD CONSTRAINT "marketing_meta_accounts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_meta_publication_attempts" ADD CONSTRAINT "marketing_meta_publication_attempts_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "marketing_publications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
