import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getWorkspaceProgress } from "@/lib/db/queries/progress";
import { ProgressScreen } from "@/components/progress/progress-screen";

export const metadata: Metadata = { title: "Progress" };

// Leadership view: overall completion, per-target progress and a
// per-person breakdown. Visible to every workspace member — progress
// is shared, and only status *changes* are permission-gated.
export default async function ProgressPage({
  searchParams,
}: {
  searchParams: Promise<{ team?: string }>;
}) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const { team } = await searchParams;

  const [workspace, teams] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: session.workspaceId },
      select: { name: true },
    }),
    prisma.team.findMany({
      where: { workspaceId: session.workspaceId, archivedAt: null },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  if (!workspace) redirect("/signin");

  // Only accept a team id that belongs to this workspace.
  const selectedTeamId = teams.some((t) => t.id === team) ? team! : null;
  const progress = await getWorkspaceProgress(session.workspaceId, selectedTeamId);

  return (
    <ProgressScreen
      workspaceName={workspace.name}
      teams={teams}
      selectedTeamId={selectedTeamId}
      progress={progress}
    />
  );
}
