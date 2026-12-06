import { NextResponse } from "next/server";

import { bearerToken, parseWebsiteLead } from "@/lib/inbound/logic";
import {
  allowInboundRequest,
  authenticateInboundKey,
  receiveWebsiteLead,
} from "@/lib/inbound/service";

// Website enquiries → CRM leads. Public route (see auth.config.ts);
// authenticated with a workspace inbound key from Settings → Integrations.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAUTHORIZED = { error: "Unauthorized" };

export async function POST(req: Request) {
  const raw = bearerToken(req.headers.get("authorization"));
  const key = raw ? await authenticateInboundKey(raw) : null;
  if (!key) return NextResponse.json(UNAUTHORIZED, { status: 401 });

  if (!allowInboundRequest(key.id)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const parsed = parseWebsiteLead(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const r = await receiveWebsiteLead(key, parsed.data);
    return NextResponse.json(
      { leadId: r.leadId, ...(r.duplicateOf ? { duplicateOf: r.duplicateOf } : {}) },
      { status: r.status },
    );
  } catch (err) {
    console.error("[inbound] website-lead failed", err);
    return NextResponse.json({ error: "Could not record the enquiry" }, { status: 500 });
  }
}
