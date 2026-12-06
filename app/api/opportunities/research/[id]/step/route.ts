import { after, NextResponse } from "next/server";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { jobForRow, jobOrigin, runAndChain } from "@/lib/ai/jobs/runner";

// A stalled job's next slice can run inside this request.
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

// Status of a run. The work itself happens in a background AI job
// (lib/ai/jobs), so this only reads; it re-schedules a stalled job.
export async function POST(req: Request, { params }: Ctx) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await params;
  const row = await prisma.opportunityResearch.findFirst({
    where: { id, workspaceId: session.workspaceId, userId: session.userId },
    select: { id: true, workspaceId: true, userId: true, status: true, messages: true, results: true, error: true },
  });
  if (!row) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const job = await jobForRow({ kind: "opportunity_research", key: "researchId", row });
  if (job?.stalled && row.status === "running") {
    const jobsOrigin = jobOrigin(req);
    after(() => runAndChain(job.id, jobsOrigin));
  }
  return NextResponse.json({ id: row.id, status: row.status, results: row.results, error: row.error, jobId: job?.id ?? null });
}
