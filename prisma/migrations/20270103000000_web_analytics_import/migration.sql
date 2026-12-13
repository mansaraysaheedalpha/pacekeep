-- CreateTable
CREATE TABLE "marketing_web_analytics_settings" (
    "workspace_id" TEXT NOT NULL,
    "ga4_property_id" TEXT,
    "search_console_site_url" TEXT,
    "last_sync_at" TIMESTAMP(3),
    "last_sync_error" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketing_web_analytics_settings_pkey" PRIMARY KEY ("workspace_id")
);

-- CreateTable
CREATE TABLE "marketing_web_traffic_days" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "session_source" TEXT NOT NULL,
    "session_medium" TEXT NOT NULL,
    "session_campaign_name" TEXT NOT NULL,
    "landing_page" TEXT NOT NULL,
    "sessions" INTEGER NOT NULL,
    "total_users" INTEGER NOT NULL,
    "engaged_sessions" INTEGER NOT NULL,
    "key_events" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "marketing_web_traffic_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_search_days" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "query" TEXT NOT NULL,
    "page" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "ctr" DOUBLE PRECISION NOT NULL,
    "position" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "marketing_search_days_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "marketing_web_traffic_days_workspace_id_date_idx" ON "marketing_web_traffic_days"("workspace_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_web_traffic_days_workspace_id_date_session_source_key" ON "marketing_web_traffic_days"("workspace_id", "date", "session_source", "session_medium", "session_campaign_name", "landing_page");

-- CreateIndex
CREATE INDEX "marketing_search_days_workspace_id_date_idx" ON "marketing_search_days"("workspace_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_search_days_workspace_id_date_query_page_key" ON "marketing_search_days"("workspace_id", "date", "query", "page");

-- AddForeignKey
ALTER TABLE "marketing_web_analytics_settings" ADD CONSTRAINT "marketing_web_analytics_settings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_web_traffic_days" ADD CONSTRAINT "marketing_web_traffic_days_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_search_days" ADD CONSTRAINT "marketing_search_days_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

