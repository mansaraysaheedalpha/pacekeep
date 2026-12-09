-- CreateTable
CREATE TABLE "landing_pages" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" TEXT,
    "slug" VARCHAR(80) NOT NULL,
    "title" VARCHAR(70) NOT NULL,
    "description" VARCHAR(160) NOT NULL,
    "headline" VARCHAR(120) NOT NULL,
    "intro" VARCHAR(600) NOT NULL,
    "cta_label" VARCHAR(40) NOT NULL,
    "cta_href" VARCHAR(200) NOT NULL,
    "author_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "published_slug" VARCHAR(80),
    "published_title" VARCHAR(70),
    "published_description" VARCHAR(160),
    "published_headline" VARCHAR(120),
    "published_intro" VARCHAR(600),
    "published_cta_label" VARCHAR(40),
    "published_cta_href" VARCHAR(200),
    "published_campaign_id" TEXT,
    "published_campaign_code" TEXT,
    "published_at" TIMESTAMP(3),
    "published_by" TEXT,

    CONSTRAINT "landing_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "landing_page_sections" (
    "id" TEXT NOT NULL,
    "landing_page_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "heading" VARCHAR(120) NOT NULL,
    "body" VARCHAR(2000) NOT NULL,

    CONSTRAINT "landing_page_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "landing_page_published_sections" (
    "id" TEXT NOT NULL,
    "landing_page_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "heading" VARCHAR(120) NOT NULL,
    "body" VARCHAR(2000) NOT NULL,

    CONSTRAINT "landing_page_published_sections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "landing_pages_workspace_id_campaign_id_idx" ON "landing_pages"("workspace_id", "campaign_id");

-- CreateIndex
CREATE UNIQUE INDEX "landing_pages_workspace_id_slug_key" ON "landing_pages"("workspace_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "landing_pages_workspace_id_published_slug_key" ON "landing_pages"("workspace_id", "published_slug");

-- CreateIndex
CREATE UNIQUE INDEX "landing_page_sections_landing_page_id_position_key" ON "landing_page_sections"("landing_page_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "landing_page_published_sections_landing_page_id_position_key" ON "landing_page_published_sections"("landing_page_id", "position");

-- AddForeignKey
ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_published_by_fkey" FOREIGN KEY ("published_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "landing_page_sections" ADD CONSTRAINT "landing_page_sections_landing_page_id_fkey" FOREIGN KEY ("landing_page_id") REFERENCES "landing_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "landing_page_published_sections" ADD CONSTRAINT "landing_page_published_sections_landing_page_id_fkey" FOREIGN KEY ("landing_page_id") REFERENCES "landing_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

