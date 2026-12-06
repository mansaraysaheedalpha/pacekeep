import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

// The signed-in user's saved Guide conversation: read, save, or clear
// ("Start over"). One per person per workspace; progress is kept.
const MAX_BYTES = 1_500_000;

export async function GET() {
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const chat = await prisma.guideChat.findUnique({
    where: { workspaceId_userId: { workspaceId: session.workspaceId, userId: session.userId } },
  });
  return NextResponse.json({ api: chat?.messages ?? [], bubbles: chat?.bubbles ?? [] });
}

export async function PUT(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return NextResponse.json({ error: "This chat is too long to save. Start over." }, { status: 413 });
  let body: { api?: unknown; bubbles?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  if (!Array.isArray(body.api) || !Array.isArray(body.bubbles)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const key = { workspaceId: session.workspaceId, userId: session.userId };
  const data = { messages: body.api as Prisma.InputJsonValue, bubbles: body.bubbles as Prisma.InputJsonValue };
  await prisma.guideChat.upsert({ where: { workspaceId_userId: key }, create: { ...key, ...data }, update: data });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  await prisma.guideChat.deleteMany({ where: { workspaceId: session.workspaceId, userId: session.userId } });
  return NextResponse.json({ ok: true });
}
