import type { Metadata } from "next";
import Link from "next/link";

import { getCurrentSession } from "@/lib/auth/session";
import { listNotificationsForUser } from "@/lib/db/queries/notifications";
import { NotificationsInbox } from "@/components/notifications/notifications-inbox";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const session = await getCurrentSession();
  const rows = await listNotificationsForUser({
    workspaceId: session.workspaceId,
    userId: session.userId,
  });

  return (
    <NotificationsInbox
      rows={rows.map((n) => ({
        id: n.id,
        kind: n.kind,
        readAt: n.readAt ? n.readAt.toISOString() : null,
        createdAt: n.createdAt.toISOString(),
        targetId: n.targetId,
        targetTitle: n.target?.title ?? null,
        taskId: n.taskId,
        taskTitle: n.task?.title ?? null,
        planId: n.planId,
        planName: n.plan?.name ?? null,
        actorName: n.actor?.name ?? null,
        payload:
          n.payload && typeof n.payload === "object" && !Array.isArray(n.payload)
            ? (n.payload as Record<string, unknown>)
            : null,
      }))}
      preferencesHref="/notifications/preferences"
      backHref="/"
      userId={session.userId}
      workspaceId={session.workspaceId}
    >
      <Link
        href="/notifications/preferences"
        className="text-xs font-medium text-gray-500 underline-offset-2 hover:text-gray-700 hover:underline"
      >
        Preferences
      </Link>
    </NotificationsInbox>
  );
}
