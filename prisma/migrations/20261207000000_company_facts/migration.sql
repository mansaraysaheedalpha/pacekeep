-- CreateTable
CREATE TABLE "company_facts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "review_by" TIMESTAMP(3),
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_facts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_facts_workspace_id_category_idx" ON "company_facts"("workspace_id", "category");

-- AddForeignKey
ALTER TABLE "company_facts" ADD CONSTRAINT "company_facts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "company_facts" ADD CONSTRAINT "company_facts_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
