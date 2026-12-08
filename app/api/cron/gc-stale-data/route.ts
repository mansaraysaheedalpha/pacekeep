// Vercel Cron entry point — garbage-collects rows that are bounded by
// the application contract but unbounded by the schema and abandoned R2 uploads:
//
//   • applied_mutations — L2 idempotency cache. Every queued mutation
//     writes one row. TTL 30 days: deliberately generous, because the
//     client-side L2 queue purges resolved entries after 30 seconds
//     (drain.ts APPLIED_GRACE_MS). A 30-day-stale row is well past
//     useful. If a client somehow retries a `clientOpId` older than
//     the TTL, the withIdempotency lookup misses and the mutation
//     re-applies — designed around a finite TTL.
//
//   • password_reset_tokens — auth tokens. Active TTL is 1 hour (the
//     `expiresAt` column). Anything 7 days old is definitely past
//     usable; the GC just keeps the table bounded against high-volume
//     password-reset campaigns. Tokens are stored as a sha256 hash, so
//     the rows have no inherent secrecy concern beyond table size.
//
// Combined into one route to share the cron slot. Each delete is
// independent — one failing doesn't block the other.
//
// Same `CRON_SECRET` constant-time auth as the other crons.

import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "crypto";

import { cleanDeletedWorkspaceAssets } from "@/lib/marketing/assets/workspace-cleanup";
import { cleanExpiredAssetUploads } from "@/lib/marketing/assets/cleanup";
import { prisma } from "@/lib/db/prisma";

export const runtime = "nodejs";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const APPLIED_MUTATIONS_TTL_DAYS = 30;
const PASSWORD_RESET_TOKEN_TTL_DAYS = 7;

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

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const now = Date.now();
  const appliedMutationsCutoff = new Date(
    now - APPLIED_MUTATIONS_TTL_DAYS * MS_PER_DAY,
  );
  const passwordResetCutoff = new Date(
    now - PASSWORD_RESET_TOKEN_TTL_DAYS * MS_PER_DAY,
  );

  // The cleanup operations are isolated — if one throws (e.g. a
  // long-running open transaction blocks the delete), the other still
  // runs. Promise.allSettled to surface partial outcomes; the response
  // reports counts and any error code.
  const [applied, tokens, assets, deletedWorkspaceAssets] = await Promise.allSettled([
    prisma.appliedMutation.deleteMany({
      where: { createdAt: { lt: appliedMutationsCutoff } },
    }),
    prisma.passwordResetToken.deleteMany({
      where: { createdAt: { lt: passwordResetCutoff } },
    }),
    cleanExpiredAssetUploads(now),
    cleanDeletedWorkspaceAssets(now),
  ]);

  return NextResponse.json({
    ok: true,
    appliedMutations:
      applied.status === "fulfilled"
        ? {
            deleted: applied.value.count,
            cutoff: appliedMutationsCutoff.toISOString(),
            ttlDays: APPLIED_MUTATIONS_TTL_DAYS,
          }
        : { error: String(applied.reason) },
    deletedWorkspaceAssets: deletedWorkspaceAssets.status === "fulfilled" ? deletedWorkspaceAssets.value : { error: "Deleted workspace asset cleanup did not finish." },
    assetUploads: assets.status === "fulfilled" ? assets.value : { error: "Asset cleanup did not finish." },
    passwordResetTokens:
      tokens.status === "fulfilled"
        ? {
            deleted: tokens.value.count,
            cutoff: passwordResetCutoff.toISOString(),
            ttlDays: PASSWORD_RESET_TOKEN_TTL_DAYS,
          }
        : { error: String(tokens.reason) },
  });
}
