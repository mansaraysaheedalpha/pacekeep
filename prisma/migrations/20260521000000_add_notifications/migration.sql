-- CreateEnum
CREATE TYPE "notification_kind" AS ENUM ('target_assigned', 'target_due_soon', 'target_overdue', 'target_completed_by_other', 'plan_activity');

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" "notification_kind" NOT NULL,
    "target_id" TEXT,
    "plan_id" TEXT,
    "actor_user_id" TEXT,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "push_enabled" BOOLEAN NOT NULL DEFAULT true,
    "notify_target_assigned" BOOLEAN NOT NULL DEFAULT true,
    "notify_target_due_soon" BOOLEAN NOT NULL DEFAULT true,
    "notify_target_overdue" BOOLEAN NOT NULL DEFAULT true,
    "notify_target_completed_by_other" BOOLEAN NOT NULL DEFAULT false,
    "notify_plan_activity" BOOLEAN NOT NULL DEFAULT false,
    "push_subscription" JSONB,
    "push_subscription_updated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_user_id_workspace_id_created_at_idx" ON "notifications"("user_id", "workspace_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_user_id_key" ON "notification_preferences"("user_id");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_target_id_fkey" FOREIGN KEY ("target_id") REFERENCES "targets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Partial unique indexes for per-(user, target) dedupe of scheduled notifications.
-- A user shouldn't get two "due tomorrow" notifications for the same target.
-- Prisma 6's schema language doesn't model partial indexes; declared here directly.
CREATE UNIQUE INDEX "notifications_dedupe_due_soon"
  ON "notifications" ("user_id", "target_id")
  WHERE "kind" = 'target_due_soon' AND "target_id" IS NOT NULL;

CREATE UNIQUE INDEX "notifications_dedupe_overdue"
  ON "notifications" ("user_id", "target_id")
  WHERE "kind" = 'target_overdue' AND "target_id" IS NOT NULL;

-- Partial index optimising "unread count for user in this workspace".
CREATE INDEX "notifications_unread"
  ON "notifications" ("user_id", "workspace_id")
  WHERE "read_at" IS NULL;
