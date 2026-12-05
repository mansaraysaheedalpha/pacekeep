import { NextResponse } from "next/server";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

// The signed-in user's recent assistant chats (their own only).
// Also prunes their chats untouched for 90 days.
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;

export async function GET() {
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const mine = { workspaceId: session.workspaceId, userId: session.userId };
  await prisma.assistantChat.deleteMany({ where: { ...mine, updatedAt: { lt: new Date(Date.now() - KEEP_MS) } } });
  const chats = await prisma.assistantChat.findMany({
    where: mine,
    select: { id: true, title: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
    take: 50,
  });
  return NextResponse.json({ chats: chats.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt.toISOString() })) });
}
