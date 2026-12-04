import { NextResponse } from "next/server";

import { logLeadActivityAction } from "@/app/_actions/leads";

// Receives navigator.sendBeacon() logs from the WhatsApp sheet. A beacon
// is delivered even when the page is backgrounded or unloaded, which
// happens on phones the moment the WhatsApp app opens. Same-origin
// only; auth and tenant scoping happen inside logLeadActivityAction.
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await req.text());
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const res = await logLeadActivityAction(raw as Parameters<typeof logLeadActivityAction>[0]);
  return NextResponse.json(res, { status: res.ok ? 200 : 400 });
}
