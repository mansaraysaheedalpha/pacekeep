-- CreateTable
CREATE TABLE "guide_progress" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "topic_id" TEXT NOT NULL,
    "completed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guide_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guide_chats" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "messages" JSONB NOT NULL,
    "bubbles" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guide_chats_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guide_progress_workspace_id_idx" ON "guide_progress"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "guide_progress_workspace_id_user_id_topic_id_key" ON "guide_progress"("workspace_id", "user_id", "topic_id");

-- CreateIndex
CREATE UNIQUE INDEX "guide_chats_workspace_id_user_id_key" ON "guide_chats"("workspace_id", "user_id");

-- AddForeignKey
ALTER TABLE "guide_progress" ADD CONSTRAINT "guide_progress_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_progress" ADD CONSTRAINT "guide_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_chats" ADD CONSTRAINT "guide_chats_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_chats" ADD CONSTRAINT "guide_chats_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

