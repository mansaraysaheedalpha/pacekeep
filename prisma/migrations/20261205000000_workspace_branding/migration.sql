-- CreateTable
CREATE TABLE "workspace_branding" (
    "workspace_id" TEXT NOT NULL,
    "logo" TEXT,
    "legal_name" TEXT,
    "tagline" TEXT,
    "address" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "website" TEXT,
    "reg_no" TEXT,
    "color" TEXT,
    "footer" TEXT,
    "signatory" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_branding_pkey" PRIMARY KEY ("workspace_id")
);

-- AddForeignKey
ALTER TABLE "workspace_branding" ADD CONSTRAINT "workspace_branding_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
