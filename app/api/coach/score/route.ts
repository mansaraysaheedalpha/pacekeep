import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";

import { getOptionalSession } from "@/lib/auth/session";
import { scoreLead } from "@/lib/coach/service";

// Scores one lead (fit 0-100). Optional quick web research. Vercel stops
// at 60s; the scorer has a 52s budget, like the assistant.
// DEEP tier (Opus 5.5, medium) is slower than the old low effort: allow longer.
export const maxDuration = 300;

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  let body: { leadId?: unknown; research?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  if (typeof body.leadId !== "string" || !body.leadId) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const res = await scoreLead(
    { workspaceId: session.workspaceId, userId: session.userId },
    body.leadId,
    { research: body.research !== false, budgetMs: 150_000 },
  );
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.error === "Lead not found." ? 404 : 502 });
  revalidatePath("/crm");
  revalidatePath(`/crm/${body.leadId}`);
  return NextResponse.json(res.data);
}
