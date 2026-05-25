import type { Metadata } from "next";

import { getCurrentSession } from "@/lib/auth/session";
import {
  getWorkspaceById,
  getWorkspaceCounts,
} from "@/lib/db/queries/workspaces";
import {
  listMembers,
  listOrphanedTargets,
} from "@/lib/db/queries/members";
import { listJoinCodes } from "@/lib/db/queries/join-codes";
import { getTeamsForWorkspace } from "@/lib/db/queries/teams";
import { prefixForSlug } from "@/lib/join-code";
import { SettingsScreen } from "@/components/settings/settings-screen";

export const metadata: Metadata = { title: "Workspace settings" };

export default async function SettingsPage() {
  const session = await getCurrentSession();

  const [workspace, members, codes, counts, orphanedTargets, teams] =
    await Promise.all([
      getWorkspaceById(session.workspaceId),
      listMembers(session.workspaceId),
      listJoinCodes(session.workspaceId),
      getWorkspaceCounts(session.workspaceId),
      // Admins-only data, but cheap enough to fetch unconditionally.
      // The UI gates the banner on session.role anyway.
      listOrphanedTargets(session.workspaceId),
      // Includes archived so the settings UI can show them under a
      // collapsed "Show archived" affordance.
      getTeamsForWorkspace(session.workspaceId, { includeArchived: true }),
    ]);

  if (!workspace) {
    return (
      <main className="grid min-h-screen place-items-center bg-gray-50 px-6 text-center">
        <p className="text-sm text-gray-600">Workspace not found.</p>
      </main>
    );
  }

  return (
    <SettingsScreen
      workspace={{
        id: workspace.id,
        name: workspace.name,
        locale: workspace.locale,
      }}
      currentUserId={session.userId}
      myRole={session.role}
      members={members.map((m) => ({
        userId: m.userId,
        name: m.name,
        email: m.email,
        role: m.role as "admin" | "member",
        joinedAt: m.joinedAt.toISOString(),
      }))}
      activeCodes={codes.active.map((c) => ({
        id: c.id,
        code: c.code,
        uses: c.uses,
        maxUses: c.maxUses,
        expiresAt: c.expiresAt ? c.expiresAt.toISOString() : null,
        revokedAt: c.revokedAt ? c.revokedAt.toISOString() : null,
        createdAt: c.createdAt.toISOString(),
      }))}
      inactiveCodes={codes.inactive.map((c) => ({
        id: c.id,
        code: c.code,
        uses: c.uses,
        maxUses: c.maxUses,
        expiresAt: c.expiresAt ? c.expiresAt.toISOString() : null,
        revokedAt: c.revokedAt ? c.revokedAt.toISOString() : null,
        createdAt: c.createdAt.toISOString(),
      }))}
      codePrefix={prefixForSlug(workspace.slug)}
      counts={{ plans: counts.plans, targets: counts.targets, codes: counts.codes }}
      orphanedTargets={orphanedTargets.map((o) => ({
        id: o.id,
        title: o.title,
        ownerName: o.ownerName,
      }))}
      teams={teams.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        memberCount: t.memberCount,
        targetCount: t.targetCount,
        archivedAt: t.archivedAt ? t.archivedAt.toISOString() : null,
      }))}
    />
  );
}

