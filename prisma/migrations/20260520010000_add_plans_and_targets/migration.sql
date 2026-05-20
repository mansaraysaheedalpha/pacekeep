-- CreateEnum
CREATE TYPE "target_status" AS ENUM ('todo', 'in_progress', 'done', 'blocked');

-- CreateEnum
CREATE TYPE "target_activity_action" AS ENUM ('created', 'updated', 'status_changed', 'assigned', 'note_added');

-- CreateTable
CREATE TABLE "plans" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "targets" (
    "id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "owner_user_id" TEXT,
    "status" "target_status" NOT NULL DEFAULT 'todo',
    "due_date" DATE,
    "completed_at" TIMESTAMP(3),
    "carried_over_from" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "target_activity" (
    "id" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT,
    "action" "target_activity_action" NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "target_activity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "plans_workspace_id_starts_on_idx" ON "plans"("workspace_id", "starts_on");

-- CreateIndex
CREATE INDEX "plans_workspace_id_archived_at_idx" ON "plans"("workspace_id", "archived_at");

-- CreateIndex
CREATE INDEX "targets_workspace_id_idx" ON "targets"("workspace_id");

-- CreateIndex
CREATE INDEX "targets_plan_id_idx" ON "targets"("plan_id");

-- CreateIndex
CREATE INDEX "targets_plan_id_status_idx" ON "targets"("plan_id", "status");

-- CreateIndex
CREATE INDEX "targets_owner_user_id_idx" ON "targets"("owner_user_id");

-- CreateIndex
CREATE INDEX "target_activity_target_id_created_at_idx" ON "target_activity"("target_id", "created_at");

-- CreateIndex
CREATE INDEX "target_activity_workspace_id_created_at_idx" ON "target_activity"("workspace_id", "created_at");

-- AddForeignKey
ALTER TABLE "plans" ADD CONSTRAINT "plans_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "targets" ADD CONSTRAINT "targets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "targets" ADD CONSTRAINT "targets_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "targets" ADD CONSTRAINT "targets_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "targets" ADD CONSTRAINT "targets_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "targets" ADD CONSTRAINT "targets_carried_over_from_fkey" FOREIGN KEY ("carried_over_from") REFERENCES "targets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "target_activity" ADD CONSTRAINT "target_activity_target_id_fkey" FOREIGN KEY ("target_id") REFERENCES "targets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "target_activity" ADD CONSTRAINT "target_activity_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "target_activity" ADD CONSTRAINT "target_activity_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
