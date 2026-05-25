// Vercel Cron entry point — weekly team digest + workspace-admin rollup.
//
// Schedule: Mondays at 08:00 UTC (see vercel.json). Two passes:
//
//   1) Per team: build the structured digest, mint one team_digest
//      notification per team_admin who hasn't opted out.
//   2) Per workspace (over the digests collected in pass 1): mint one
//      workspace_digest_rollup notification per workspace_admin who
//      has opted IN (default off — see notify_workspace_digest_rollup).
//
// The rollup payload bundles per-team mini-digests so the admin sees
// every team's state in one expandable inbox card.
//
// Same auth contract as /api/cron/notifications: Vercel sends
// `Authorization: Bearer $CRON_SECRET`; we compare in constant time.

import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "crypto";

import { prisma } from "@/lib/db/prisma";
import {
  buildTeamDigest,
  digestHasSignal,
  type TeamDigestData,
} from "@/lib/db/queries/team-digest";
import {
  notifyTeamDigest,
  notifyWorkspaceDigestRollup,
} from "@/lib/notifications/fan-out";
import {
  summariseTeamDigest,
  type DigestSummary,
} from "@/lib/notifications/llm-summary";
import { dispatchPushForNotifications } from "@/lib/notifications/push";
import type { Notification } from "@prisma/client";

export const runtime = "nodejs";

function timingSafeEqualStrings(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

function authorized(req: NextRequest): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false; // Fail closed.
  const header = req.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  return timingSafeEqualStrings(header.slice(prefix.length), expected);
}

// Per-workspace bucket carrying the team digests + LLM enhancement
// gathered in pass 1. Pass 2 reads from this map to build rollups.
type WorkspaceBucket = {
  workspaceId: string;
  workspaceName: string;
  windowStart: string;
  windowEnd: string;
  teams: Array<{ digest: TeamDigestData; llm: DigestSummary | null }>;
};

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const teams = await prisma.team.findMany({
    where: { archivedAt: null },
    select: {
      id: true,
      workspaceId: true,
      workspace: { select: { name: true } },
      members: {
        where: { role: "team_admin" },
        select: { userId: true },
      },
    },
  });

  let scanned = 0;
  let quietTeams = 0;
  let mintedTeamRows = 0;
  let mintedRollupRows = 0;
  let skippedNoAdmin = 0;
  let llmEnhanced = 0;
  const minted: Notification[] = [];

  // Workspace bucket map for pass 2. Key is workspaceId.
  const buckets = new Map<string, WorkspaceBucket>();

  // ─── Pass 1: per-team digests ────────────────────────────────────
  for (const team of teams) {
    scanned += 1;

    if (team.members.length === 0) {
      // No team_admin to notify directly — but the digest still
      // matters for any workspace admin who opted in to the rollup,
      // so we still build and bucket it.
      skippedNoAdmin += 1;
    }

    const digest = await buildTeamDigest(team.workspaceId, team.id);
    if (!digest) continue;
    if (!digestHasSignal(digest)) {
      quietTeams += 1;
      continue;
    }

    const llm = await summariseTeamDigest(digest);
    if (llm) llmEnhanced += 1;

    // Bucket for the rollup pass.
    let bucket = buckets.get(team.workspaceId);
    if (!bucket) {
      bucket = {
        workspaceId: team.workspaceId,
        workspaceName: team.workspace.name,
        windowStart: digest.windowStart,
        windowEnd: digest.windowEnd,
        teams: [],
      };
      buckets.set(team.workspaceId, bucket);
    }
    bucket.teams.push({ digest, llm });

    // Mint per-team notifications to team admins.
    if (team.members.length > 0) {
      const teamPayload: Record<string, unknown> = {
        teamName: digest.teamName,
        teamId: digest.teamId,
        windowStart: digest.windowStart,
        windowEnd: digest.windowEnd,
        completedCount: digest.completedLastWeek.count,
        completedSamples: digest.completedLastWeek.samples,
        inProgressCount: digest.inProgress.count,
        blockedCount: digest.blocked.count,
        blockedItems: digest.blocked.items,
        overdueCount: digest.overdue.count,
        overdueItems: digest.overdue.items,
        stalledOwners: digest.stalledOwners,
        perTargetProgress: digest.perTargetProgress,
        summary: llm?.summary,
        suggestions: llm?.suggestions,
      };

      for (const m of team.members) {
        const n = await notifyTeamDigest({
          workspaceId: team.workspaceId,
          teamId: team.id,
          recipientUserId: m.userId,
          payload: teamPayload,
        });
        if (n) {
          minted.push(n);
          mintedTeamRows += 1;
        }
      }
    }
  }

  // ─── Pass 2: workspace-admin rollups ─────────────────────────────
  // For each workspace that had at least one signaling team, look up
  // workspace admins, then per admin call notifyWorkspaceDigestRollup
  // — which gates on the user's opt-in pref and returns null when off.
  for (const bucket of buckets.values()) {
    if (bucket.teams.length === 0) continue;

    const workspaceAdmins = await prisma.workspaceMember.findMany({
      where: { workspaceId: bucket.workspaceId, role: "admin" },
      select: { userId: true },
    });
    if (workspaceAdmins.length === 0) continue;

    const rollupPayload: Record<string, unknown> = {
      workspaceName: bucket.workspaceName,
      windowStart: bucket.windowStart,
      windowEnd: bucket.windowEnd,
      // Per-team mini-digest entries. Each carries enough for the
      // rollup card to render a one-line summary + LLM blurb +
      // tap-through link to the team detail page.
      teams: bucket.teams.map(({ digest, llm }) => ({
        teamId: digest.teamId,
        teamName: digest.teamName,
        completedCount: digest.completedLastWeek.count,
        inProgressCount: digest.inProgress.count,
        blockedCount: digest.blocked.count,
        overdueCount: digest.overdue.count,
        stalledOwnerCount: digest.stalledOwners.length,
        summary: llm?.summary,
      })),
    };

    for (const a of workspaceAdmins) {
      const n = await notifyWorkspaceDigestRollup({
        workspaceId: bucket.workspaceId,
        recipientUserId: a.userId,
        payload: rollupPayload,
      });
      if (n) {
        minted.push(n);
        mintedRollupRows += 1;
      }
    }
  }

  await dispatchPushForNotifications(minted);

  return NextResponse.json({
    ok: true,
    scanned,
    quietTeams,
    skippedNoAdmin,
    llmEnhanced,
    minted: {
      teamDigests: mintedTeamRows,
      workspaceRollups: mintedRollupRows,
    },
  });
}
