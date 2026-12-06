import type { Metadata } from "next";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { GuideScreen, type GuideBubble } from "@/components/guide/guide-screen";

export const metadata: Metadata = { title: "Guide" };

// The Guide: a topic checklist plus the onboarding tutor chat. The saved
// conversation and progress come from the server so learners resume.
export default async function GuidePage() {
  const session = await getCurrentSession();
  const key = { workspaceId: session.workspaceId, userId: session.userId };
  const [rows, chat] = await Promise.all([
    prisma.guideProgress.findMany({ where: key, select: { topicId: true } }),
    prisma.guideChat.findUnique({ where: { workspaceId_userId: key } }),
  ]);
  return (
    <GuideScreen
      initialDone={rows.map((r) => r.topicId)}
      initialApi={Array.isArray(chat?.messages) ? (chat.messages as unknown[]) : []}
      initialBubbles={Array.isArray(chat?.bubbles) ? (chat.bubbles as GuideBubble[]) : []}
    />
  );
}
