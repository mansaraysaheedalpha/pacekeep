-- CreateTable
CREATE TABLE "prospect_searches" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "query" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "messages" JSONB NOT NULL,
    "results" JSONB,
    "error" TEXT,
    "locked_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prospect_searches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "prospect_searches_workspace_id_user_id_created_at_idx" ON "prospect_searches"("workspace_id", "user_id", "created_at");

-- AddForeignKey
ALTER TABLE "prospect_searches" ADD CONSTRAINT "prospect_searches_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "prospect_searches" ADD CONSTRAINT "prospect_searches_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
