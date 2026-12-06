import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { listMembers } from "@/lib/db/queries/members";
import { nextTopic, progress } from "@/lib/guide/logic";
import { TOPICS } from "@/lib/guide/topics";

export const metadata: Metadata = { title: "Onboarding progress" };

// Admins: how far each member has got with the Guide (topics done / total).
export default async function OnboardingProgressPage() {
  const session = await getCurrentSession();
  const isAdmin = session.role === "admin";
  const [members, rows] = isAdmin
    ? await Promise.all([
        listMembers(session.workspaceId),
        prisma.guideProgress.findMany({
          where: { workspaceId: session.workspaceId },
          select: { userId: true, topicId: true, completedAt: true },
        }),
      ])
    : [[], []];
  const byUser = new Map<string, { ids: string[]; last: Date | null }>();
  for (const r of rows) {
    const u = byUser.get(r.userId) ?? { ids: [], last: null };
    u.ids.push(r.topicId);
    if (!u.last || r.completedAt > u.last) u.last = r.completedAt;
    byUser.set(r.userId, u);
  }

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-24">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href="/settings" aria-label="Back to settings" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-xl font-semibold text-gray-900">Onboarding progress</h1>
      </header>
      {!isAdmin ? (
        <p className="mt-4 px-5 text-sm text-gray-600">Only workspace admins can see onboarding progress.</p>
      ) : (
        <>
          <p className="mt-1 px-5 text-sm text-gray-600">Topics each member has covered with the Guide. Anyone can open it from the Guide tab or the ? icon.</p>
          <ul className="mx-4 mt-4 divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
            {members.map((m) => {
              const u = byUser.get(m.userId);
              const p = progress(TOPICS, u?.ids ?? []);
              const next = nextTopic(TOPICS, u?.ids ?? []);
              return (
                <li key={m.userId} className="px-3 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-medium text-gray-900">{m.name}</span>
                    <span className="shrink-0 text-sm tabular-nums text-gray-700">
                      {p.done} / {p.total}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100">
                    <div className="h-1.5 rounded-full bg-[#2E7D45]" style={{ width: `${p.percent}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-gray-500">
                    {p.done === 0
                      ? "Not started"
                      : next
                        ? `Next: ${next.title} · last active ${u!.last!.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
                        : "All topics done"}
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </main>
  );
}
