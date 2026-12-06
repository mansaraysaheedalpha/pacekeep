import { after, NextResponse } from "next/server";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { createJob, jobOrigin, scheduleStep } from "@/lib/ai/jobs/runner";
import { initialMessages, querySchema } from "@/lib/opportunities/research";

// Starts an opportunity research run. It runs as a background AI job;
// the screen polls /step for status.
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "The assistant isn't set up yet." }, { status: 503 });

  const parsed = querySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Describe the market, e.g. Hotels in Freetown." }, { status: 400 });

  const running = await prisma.opportunityResearch.count({
    where: { workspaceId: session.workspaceId, userId: session.userId, status: "running", createdAt: { gt: new Date(Date.now() - 3_600_000) } },
  });
  if (running >= 1) return NextResponse.json({ error: "You already have research running. Wait for it to finish." }, { status: 429 });

  const r = await prisma.opportunityResearch.create({
    data: {
      workspaceId: session.workspaceId,
      userId: session.userId,
      query: parsed.data,
      messages: (await initialMessages(session.workspaceId, parsed.data)) as object,
    },
    select: { id: true, messages: true },
  });
  const job = await createJob({
    workspaceId: session.workspaceId,
    userId: session.userId,
    kind: "opportunity_research",
    input: { researchId: r.id },
    messages: r.messages as never,
  });
  const jobsOrigin = jobOrigin(req);
  after(() => scheduleStep(job.id, jobsOrigin));
  return NextResponse.json({ id: r.id, jobId: job.id });
}
