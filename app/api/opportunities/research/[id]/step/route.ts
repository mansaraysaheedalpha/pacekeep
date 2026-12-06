import { NextResponse } from "next/server";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { runStep } from "@/lib/opportunities/research";

export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

// Runs ~25s of the research, saves progress, and returns the status.
export async function POST(req: Request, { params }: Ctx) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await params;
  const ctx = { workspaceId: session.workspaceId, userId: session.userId, isAdmin: session.role === "admin" };
  await runStep(id, ctx);
  const r = await prisma.opportunityResearch.findFirst({
    where: { id, workspaceId: session.workspaceId, userId: session.userId },
    select: { id: true, status: true, results: true, error: true },
  });
  if (!r) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json(r);
}
