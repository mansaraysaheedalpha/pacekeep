-- CreateEnum
CREATE TYPE "tombstone_entity_type" AS ENUM ('target', 'member');

-- CreateTable
CREATE TABLE "tombstones" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "entity_type" "tombstone_entity_type" NOT NULL,
    "entity_id" TEXT NOT NULL,
    "deleted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tombstones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tombstones_workspace_id_deleted_at_idx" ON "tombstones"("workspace_id", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "tombstones_workspace_id_entity_type_entity_id_key" ON "tombstones"("workspace_id", "entity_type", "entity_id");

-- AddForeignKey
ALTER TABLE "tombstones" ADD CONSTRAINT "tombstones_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
