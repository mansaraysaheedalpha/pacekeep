-- AlterEnum
ALTER TYPE "marketing_meta_platform" ADD VALUE 'linkedin';

-- AlterTable
ALTER TABLE "marketing_meta_accounts" ADD COLUMN     "token_expires_at" TIMESTAMP(3);
