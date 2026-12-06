import { after, NextResponse } from "next/server";

import { verifyStepToken } from "@/lib/ai/jobs/logic";
import { jobOrigin, runAndChain } from "@/lib/ai/jobs/runner";

// Runs one slice of a background AI job, then chains the next slice.
// Only the server calls this: the request must carry an HMAC of the job id
// keyed by AUTH_SECRET (see lib/ai/jobs/logic.ts). It's public in
// auth.config.ts for that reason; nothing here trusts user input.
//
// 300s is Vercel's maximum for one invocation on the Hobby plan (Fluid
// compute); each slice stops starting model calls well before that.
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!verifyStepToken(id, req.headers.get("x-ai-job-token"), process.env.AUTH_SECRET)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const origin = jobOrigin(req);
  // Answer at once so the caller's invocation can end; the work runs after.
  after(() => runAndChain(id, origin));
  return NextResponse.json({ ok: true }, { status: 202 });
}
