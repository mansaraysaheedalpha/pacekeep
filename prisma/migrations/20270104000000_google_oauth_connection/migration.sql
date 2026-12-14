-- AlterTable
ALTER TABLE "marketing_web_analytics_settings" ADD COLUMN     "encrypted_google_refresh_token" TEXT,
ADD COLUMN     "google_connected_at" TIMESTAMP(3);
