-- CreateTable
CREATE TABLE "opportunity_research" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "query" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "messages" JSONB NOT NULL,
    "results" JSONB,
    "error" TEXT,
    "locked_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "opportunity_research_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunities" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'new_product',
    "status" TEXT NOT NULL DEFAULT 'idea',
    "owner_id" TEXT,
    "market" TEXT,
    "problem" TEXT,
    "who_has_it" TEXT,
    "how_to_serve" TEXT,
    "pricing_model" TEXT,
    "evidence" JSONB NOT NULL DEFAULT '[]',
    "answers" JSONB NOT NULL DEFAULT '{}',
    "package_id" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "opportunities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_experiments" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hypothesis" TEXT,
    "segment" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'other',
    "method" TEXT,
    "started_on" DATE,
    "ends_on" DATE,
    "status" TEXT NOT NULL DEFAULT 'planned',
    "result_notes" TEXT,
    "outcome" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_experiments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_experiment_leads" (
    "experiment_id" TEXT NOT NULL,
    "lead_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_experiment_leads_pkey" PRIMARY KEY ("experiment_id","lead_id")
);

-- CreateIndex
CREATE INDEX "opportunity_research_workspace_id_user_id_created_at_idx" ON "opportunity_research"("workspace_id", "user_id", "created_at");

-- CreateIndex
CREATE INDEX "opportunities_workspace_id_status_idx" ON "opportunities"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "sales_experiments_workspace_id_status_idx" ON "sales_experiments"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "sales_experiment_leads_lead_id_idx" ON "sales_experiment_leads"("lead_id");

-- AddForeignKey
ALTER TABLE "opportunity_research" ADD CONSTRAINT "opportunity_research_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_research" ADD CONSTRAINT "opportunity_research_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "service_packages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_experiments" ADD CONSTRAINT "sales_experiments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_experiments" ADD CONSTRAINT "sales_experiments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_experiment_leads" ADD CONSTRAINT "sales_experiment_leads_experiment_id_fkey" FOREIGN KEY ("experiment_id") REFERENCES "sales_experiments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_experiment_leads" ADD CONSTRAINT "sales_experiment_leads_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_experiment_leads" ADD CONSTRAINT "sales_experiment_leads_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

