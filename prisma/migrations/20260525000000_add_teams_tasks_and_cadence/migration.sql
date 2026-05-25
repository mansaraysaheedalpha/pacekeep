-- v2 restructure, additive phase. See RESTRUCTURE.md.
-- This migration is non-destructive:
--   • adds new enums (team_role, target_cadence, task_status, task_activity_action)
--   • adds new tables (teams, team_members, tasks, task_activity)
--   • adds new nullable columns to existing tables (workspaces.locale,
--     targets.team_id / cadence / starts_on / ends_on)
-- The v1 tables (plans, targets.plan_id, target_activity) keep working
-- unchanged. Data migration + read-path cutover land in subsequent
-- migrations and PRs.

-- ─── enums ────────────────────────────────────────────────────────────

-- CreateEnum
CREATE TYPE "team_role" AS ENUM ('team_admin', 'team_member');

-- CreateEnum
CREATE TYPE "target_cadence" AS ENUM ('week', 'month', 'quarter', 'year');

-- CreateEnum
CREATE TYPE "task_status" AS ENUM ('todo', 'in_progress', 'done', 'blocked');

-- CreateEnum
CREATE TYPE "task_activity_action" AS ENUM ('created', 'updated', 'status_changed', 'assigned', 'note_added');

-- ─── workspaces.locale ────────────────────────────────────────────────

-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN "locale" TEXT NOT NULL DEFAULT 'en';

-- ─── targets: team_id, cadence, starts_on, ends_on ────────────────────

-- AlterTable
ALTER TABLE "targets"
    ADD COLUMN "team_id" TEXT,
    ADD COLUMN "cadence" "target_cadence",
    ADD COLUMN "starts_on" DATE,
    ADD COLUMN "ends_on" DATE;

-- ─── teams ────────────────────────────────────────────────────────────

-- CreateTable
CREATE TABLE "teams" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "teams_workspace_id_slug_key" ON "teams"("workspace_id", "slug");

-- CreateIndex
CREATE INDEX "teams_workspace_id_idx" ON "teams"("workspace_id");

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── team_members ─────────────────────────────────────────────────────

-- CreateTable
CREATE TABLE "team_members" (
    "workspace_id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "team_role" NOT NULL DEFAULT 'team_member',
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_members_pkey" PRIMARY KEY ("team_id", "user_id")
);

-- CreateIndex
CREATE INDEX "team_members_user_id_idx" ON "team_members"("user_id");

-- CreateIndex
CREATE INDEX "team_members_workspace_id_user_id_idx" ON "team_members"("workspace_id", "user_id");

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── targets.team_id FK + indexes ─────────────────────────────────────

-- AddForeignKey
ALTER TABLE "targets" ADD CONSTRAINT "targets_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "targets_team_id_idx" ON "targets"("team_id");

-- CreateIndex
CREATE INDEX "targets_workspace_id_team_id_idx" ON "targets"("workspace_id", "team_id");

-- ─── tasks ────────────────────────────────────────────────────────────

-- CreateTable
CREATE TABLE "tasks" (
    "id" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "assignee_user_id" TEXT,
    "status" "task_status" NOT NULL DEFAULT 'todo',
    "due_date" DATE,
    "due_time" TEXT,
    "completed_at" TIMESTAMP(3),
    "carried_over_from" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tasks_workspace_id_idx" ON "tasks"("workspace_id");

-- CreateIndex
CREATE INDEX "tasks_target_id_idx" ON "tasks"("target_id");

-- CreateIndex
CREATE INDEX "tasks_target_id_status_idx" ON "tasks"("target_id", "status");

-- CreateIndex
CREATE INDEX "tasks_assignee_user_id_idx" ON "tasks"("assignee_user_id");

-- CreateIndex
CREATE INDEX "tasks_workspace_id_assignee_user_id_status_idx" ON "tasks"("workspace_id", "assignee_user_id", "status");

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_target_id_fkey" FOREIGN KEY ("target_id") REFERENCES "targets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_user_id_fkey" FOREIGN KEY ("assignee_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_carried_over_from_fkey" FOREIGN KEY ("carried_over_from") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─── task_activity ────────────────────────────────────────────────────

-- CreateTable
CREATE TABLE "task_activity" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT,
    "action" "task_activity_action" NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_activity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "task_activity_task_id_created_at_idx" ON "task_activity"("task_id", "created_at");

-- CreateIndex
CREATE INDEX "task_activity_workspace_id_created_at_idx" ON "task_activity"("workspace_id", "created_at");

-- AddForeignKey
ALTER TABLE "task_activity" ADD CONSTRAINT "task_activity_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_activity" ADD CONSTRAINT "task_activity_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_activity" ADD CONSTRAINT "task_activity_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
