import { NextResponse } from "next/server";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await params;
  const r = await prisma.opportunityResearch.findFirst({
    where: { id, workspaceId: session.workspaceId, userId: session.userId },
    select: { id: true, status: true, query: true, results: true, error: true, createdAt: true },
  });
  if (!r) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json(r);
}

export async function DELETE(req: Request, { params }: Ctx) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await params;
  await prisma.opportunityResearch.deleteMany({ where: { id, workspaceId: session.workspaceId, userId: session.userId } });
  return NextResponse.json({ ok: true });
}
