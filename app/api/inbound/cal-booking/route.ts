import { NextResponse } from "next/server";

import { parseCalBooking } from "@/lib/inbound/cal";
import { allowInboundRequest, authenticateInboundKey, receiveCalBooking } from "@/lib/inbound/service";

// Cal.com booking webhooks → CRM. Public route (see auth.config.ts).
// Cal.com can't send an Authorization header, so the workspace inbound key
// travels as ?key=. Never log the request URL.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const raw = new URL(req.url).searchParams.get("key");
  const key = raw ? await authenticateInboundKey(raw) : null;
  if (!key) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!allowInboundRequest(key.id)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const parsed = parseCalBooking(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if ("ignored" in parsed) return NextResponse.json({ ignored: true }, { status: 200 });

  try {
    const r = await receiveCalBooking(key, parsed.data);
    return NextResponse.json({ leadId: r.leadId, ...(r.replay ? { replay: true } : {}) }, { status: r.status });
  } catch (err) {
    console.error("[inbound] cal-booking failed", err instanceof Error ? err.message : "error");
    return NextResponse.json({ error: "Could not record the booking" }, { status: 500 });
  }
}
