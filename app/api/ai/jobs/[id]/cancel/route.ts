import { NextResponse } from "next/server";

import { getOptionalSession } from "@/lib/auth/session";
import { cancelJob } from "@/lib/ai/jobs/runner";

type Ctx = { params: Promise<{ id: string }> };

// Cancels a background AI job. Anyone in the job's workspace may cancel it.
export async function POST(req: Request, { params }: Ctx) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await params;
  const ok = await cancelJob(id, session.workspaceId);
  if (!ok) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
