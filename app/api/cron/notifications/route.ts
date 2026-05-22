// Vercel Cron entry point. Runs daily — see vercel.json.
//
// Auth: Vercel sends `Authorization: Bearer <CRON_SECRET>` when invoking the
// route. We compare in constant time to defeat timing oracles.

import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "crypto";

import { todayUtc } from "@/lib/date";
import {
  findTargetsDueOn,
  findTargetsOverdue,
  isMemberOfWorkspace,
} from "@/lib/db/queries/notifications";
import {
  notifyTargetDueSoon,
  notifyTargetOverdue,
} from "@/lib/notifications/fan-out";
import { dispatchPushForNotifications } from "@/lib/notifications/push";

export const runtime = "nodejs";

function timingSafeEqualStrings(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

function authorized(req: NextRequest): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false; // Refuse if not configured — fail closed.
  const header = req.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  return timingSafeEqualStrings(header.slice(prefix.length), expected);
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const now = new Date();
  const today = todayUtc(now);
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);

  const dueTomorrow = await findTargetsDueOn(tomorrow);
  const overdue = await findTargetsOverdue(today);

  const minted = [];
  let skippedExMember = 0;

  for (const t of dueTomorrow) {
    if (!t.ownerUserId) continue;
    const stillMember = await isMemberOfWorkspace({
      workspaceId: t.workspaceId,
      userId: t.ownerUserId,
    });
    if (!stillMember) {
      skippedExMember++;
      continue;
    }
    const n = await notifyTargetDueSoon({
      workspaceId: t.workspaceId,
      targetId: t.id,
      planId: t.planId,
      targetTitle: t.title,
      ownerUserId: t.ownerUserId,
    });
    if (n) minted.push(n);
  }

  for (const t of overdue) {
    if (!t.ownerUserId) continue;
    const stillMember = await isMemberOfWorkspace({
      workspaceId: t.workspaceId,
      userId: t.ownerUserId,
    });
    if (!stillMember) {
      skippedExMember++;
      continue;
    }
    const n = await notifyTargetOverdue({
      workspaceId: t.workspaceId,
      targetId: t.id,
      planId: t.planId,
      targetTitle: t.title,
      ownerUserId: t.ownerUserId,
    });
    if (n) minted.push(n);
  }

  // Push fan-out is fire-and-forget but we await the dispatch so the cron
  // doesn't return before the network calls start (Vercel's serverless can
  // freeze background work after the response).
  await dispatchPushForNotifications(minted);

  return NextResponse.json({
    ok: true,
    scanned: { dueTomorrow: dueTomorrow.length, overdue: overdue.length },
    minted: minted.length,
    skippedExMember,
  });
}
