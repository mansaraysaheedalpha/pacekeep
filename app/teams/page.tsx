import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { getCurrentSession } from "@/lib/auth/session";
import { getTeamsForWorkspace } from "@/lib/db/queries/teams";
import { TeamsSection } from "@/components/settings/teams-section";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Teams" };

// Landing for the Teams bottom-nav tab. Reuses the same TeamsSection
// component the workspace-settings screen uses so we have a single
// source of truth for list presentation, archived collapse, and the
// "+ New team" affordance. The page-level chrome here is intentionally
// minimal — a back-to-home link in the header, no kebab — because the
// detail interactions live on /settings/teams/<id>.
export default async function TeamsPage() {
  const session = await getCurrentSession();

  // Includes archived so the "Show archived" collapse still works.
  const teams = await getTeamsForWorkspace(session.workspaceId, {
    includeArchived: true,
  });

  return (
    <main
      id="main"
      tabIndex={-1}
      className="flex min-h-screen flex-col bg-gray-50"
    >
      <header className="sticky top-0 z-10 border-b border-gray-100 bg-gray-50/95 backdrop-blur">
        <div className="flex items-center gap-3 px-5 py-3">
          <Link
            href="/"
            aria-label="Back to home"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 hover:text-gray-900"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </Link>
          <h1 className="text-base font-semibold text-gray-900">Teams</h1>
        </div>
      </header>

      <TeamsSection
        teams={teams.map((t) => ({
          id: t.id,
          name: t.name,
          slug: t.slug,
          memberCount: t.memberCount,
          targetCount: t.targetCount,
          archivedAt: t.archivedAt ? t.archivedAt.toISOString() : null,
        }))}
        isAdmin={session.role === "admin"}
      />
    </main>
  );
}
