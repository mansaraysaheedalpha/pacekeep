import { after, NextResponse } from "next/server";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { isStalled, MAX_MODEL_CALLS, MAX_WEB_SEARCHES, type JobState } from "@/lib/ai/jobs/logic";
import { jobOrigin, runAndChain } from "@/lib/ai/jobs/runner";

// A stalled job's next slice can run inside this request.
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

// Status of a background AI job, for anyone in its workspace. The result
// of an assistant turn (the chat) is only returned to the user who asked.
// A job that stalled (its chained step was lost) is re-scheduled here.
export async function GET(req: Request, { params }: Ctx) {
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await params;
  const job = await prisma.aiJob.findFirst({ where: { id, workspaceId: session.workspaceId } });
  if (!job) return NextResponse.json({ error: "Not found." }, { status: 404 });

  if (isStalled(job, new Date())) {
    const origin = jobOrigin(req);
    after(() => runAndChain(job.id, origin));
  }
  const state = job.state as unknown as JobState;
  const own = job.userId === session.userId;
  return NextResponse.json({
    id: job.id,
    kind: job.kind,
    status: job.status,
    error: job.error,
    result: own || job.kind !== "assistant_turn" ? job.result : null,
    progress: {
      steps: job.steps,
      modelCalls: state?.modelCalls ?? 0,
      webSearches: state?.webSearches ?? 0,
      maxModelCalls: MAX_MODEL_CALLS,
      maxWebSearches: MAX_WEB_SEARCHES,
    },
    createdAt: job.createdAt,
    finishedAt: job.finishedAt,
  });
}
