// Vercel Cron entry point — daily GA4 + Search Console import (04:00 UTC).
// Re-imports the last 3 days for every workspace with analytics IDs, since
// both sources settle late. Same CRON_SECRET constant-time auth as the
// other crons. Responses carry counts only, never credentials or errors.

import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "crypto";

import { runDailyWebAnalyticsImport } from "@/lib/marketing/web-analytics/service";

export const runtime = "nodejs";
export const maxDuration = 300;

function authorized(req: NextRequest): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false; // Fail closed.
  const header = req.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  const a = Buffer.from(header.slice(prefix.length));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ ok: false }, { status: 401 });
  const result = await runDailyWebAnalyticsImport();
  return NextResponse.json({ ok: true, ...result });
}
