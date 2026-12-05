import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

// One assistant chat: read, save (create or update) or delete. A user
// only ever reaches their own chats.
const MAX_BYTES = 2_000_000;

type Params = { params: Promise<{ id: string }> };

async function own(id: string) {
  const session = await getOptionalSession();
  if (!session) return { session: null, chat: null };
  const chat = await prisma.assistantChat.findFirst({
    where: { id, workspaceId: session.workspaceId, userId: session.userId },
  });
  return { session, chat };
}

export async function GET(_req: Request, { params }: Params) {
  const { id } = await params;
  const { session, chat } = await own(id);
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!chat) return NextResponse.json({ error: "Chat not found." }, { status: 404 });
  return NextResponse.json({ id: chat.id, title: chat.title, api: chat.messages, bubbles: chat.bubbles });
}

export async function PUT(req: Request, { params }: Params) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return NextResponse.json({ error: "This chat is too long to save. Start a new one." }, { status: 413 });
  let body: { title?: string; api?: unknown; bubbles?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  if (!Array.isArray(body.api) || !Array.isArray(body.bubbles) || !/^[a-z0-9_-]{8,40}$/i.test(id)) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const { session, chat } = await own(id);
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const title = String(body.title ?? "Chat").trim().slice(0, 80) || "Chat";
  const data = { messages: body.api as Prisma.InputJsonValue, bubbles: body.bubbles as Prisma.InputJsonValue };
  if (chat) {
    await prisma.assistantChat.update({ where: { id: chat.id }, data });
  } else {
    // A taken id that isn't ours: refuse rather than reveal or overwrite it.
    const exists = await prisma.assistantChat.findUnique({ where: { id }, select: { id: true } });
    if (exists) return NextResponse.json({ error: "Bad request." }, { status: 400 });
    await prisma.assistantChat.create({
      data: { id, workspaceId: session.workspaceId, userId: session.userId, title, ...data },
    });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const { session, chat } = await own(id);
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (chat) await prisma.assistantChat.delete({ where: { id: chat.id } });
  return NextResponse.json({ ok: true });
}
