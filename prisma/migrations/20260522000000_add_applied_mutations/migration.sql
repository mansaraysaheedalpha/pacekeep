-- CreateTable
CREATE TABLE "applied_mutations" (
    "id" TEXT NOT NULL,
    "client_op_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "result" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "applied_mutations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "applied_mutations_user_id_created_at_idx" ON "applied_mutations"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "applied_mutations_client_op_id_user_id_key" ON "applied_mutations"("client_op_id", "user_id");

-- AddForeignKey
ALTER TABLE "applied_mutations" ADD CONSTRAINT "applied_mutations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
