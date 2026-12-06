"use client";

import { useMemo, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Bell } from "lucide-react";

import {
  describeNotification,
  NOTIFICATION_TONE,
  type NotificationLikeRow,
} from "@/lib/activity/describe";
import { formatActivityTime } from "@/lib/date";
import { cn } from "@/lib/utils";
import { markAllReadAction } from "@/app/_actions/notifications";
import { dispatchMutation } from "@/lib/offline/drain";
import type { NotificationKind } from "@prisma/client";
import { InboxOnboardingBanner } from "./onboarding-banner";
import { TeamDigestCard } from "./team-digest-card";
import { WorkspaceDigestRollupCard } from "./workspace-digest-rollup-card";
import {
  markLocalNotificationsAllReadFor,
  useLocalNotificationsForScope,
} from "@/lib/local/hooks";
import type { LocalNotification } from "@/lib/local/types";

// L3 Slab 7: notifications come from the local IndexedDB store. The
// server-rendered `rows` prop seeds the first paint. Mark-read is
// optimistic in the local store and confirms via the server action.

export type InboxRow = {
  id: string;
  kind: NotificationKind;
  readAt: string | null;
  createdAt: string;
  targetId: string | null;
  targetTitle: string | null;
  taskId: string | null;
  taskTitle: string | null;
  planId: string | null;
  planName: string | null;
  actorName: string | null;
  payload: Record<string, unknown> | null;
};

function seedLocal(
  row: InboxRow,
  userId: string,
  workspaceId: string,
): LocalNotification {
  return {
    ...row,
    userId,
    workspaceId,
    actorUserId: null,
  };
}

const TONE_DOT: Record<string, string> = {
  info: "bg-sky-500",
  success: "bg-emerald-500",
  warn: "bg-amber-500",
  danger: "bg-rose-500",
  neutral: "bg-gray-400",
};

export function NotificationsInbox({
  rows: initialRows,
  backHref,
  children,
  userId,
  workspaceId,
}: {
  rows: InboxRow[];
  preferencesHref: string;
  backHref: string;
  children?: React.ReactNode;
  userId: string;
  workspaceId: string;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();

  const seed = useMemo(
    () => initialRows.map((r) => seedLocal(r, userId, workspaceId)),
    [initialRows, userId, workspaceId],
  );
  const rows = useLocalNotificationsForScope(userId, workspaceId, seed);

  const unreadCount = useMemo(
    () => rows.filter((r) => !r.readAt).length,
    [rows],
  );

  function navTo(row: LocalNotification): string {
    if (row.kind === "announcement") return "/";
    const own = row.payload?.url;
    if (typeof own === "string" && own.startsWith("/") && !own.startsWith("//")) return own;
    if (typeof row.payload?.leadId === "string") return `/crm/${row.payload.leadId}`;
    if (row.targetId) return `/targets/${row.targetId}`;
    if (row.planId) return `/plans/${row.planId}`;
    return "/notifications";
  }

  function markRead(row: LocalNotification) {
    if (row.readAt) return;
    // L2-queueable: dispatchMutation writes the predicted (read) state
    // to the local store via apply.ts, and queues the server call.
    // Offline marks now survive — the drain picks them up on reconnect.
    void dispatchMutation({
      action: "markNotificationRead",
      args: { id: row.id },
      userId,
      workspaceId,
      targetId: null,
      planId: null,
    });
    startTransition(() => router.refresh());
  }

  function markAll() {
    void markLocalNotificationsAllReadFor(userId, workspaceId);
    startTransition(async () => {
      await markAllReadAction();
      router.refresh();
    });
  }

  return (
    <main id="main" tabIndex={-1} className="flex min-h-screen flex-col bg-gray-50 pb-12">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-gray-100 bg-gray-50/95 px-3 py-3 backdrop-blur">
        <Link
          href={backHref}
          aria-label="Back"
          className="grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 text-center text-sm font-semibold text-gray-800">
          Notifications
        </h1>
        <div className="flex items-center gap-3">
          {children}
          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={markAll}
              className="text-sm font-medium text-[#2E7D45] hover:text-[#266b3a]"
            >
              Mark all read
            </button>
          ) : (
            <span className="w-0" aria-hidden />
          )}
        </div>
      </header>

      <InboxOnboardingBanner />

      {rows.length === 0 ? (
        <EmptyState />
      ) : (
        <ul className="divide-y divide-gray-100">
          {rows.map((row) => {
            // Digest kinds get their own expand-to-see-details cards.
            // Every other kind renders as the standard one-line row.
            if (row.kind === "team_digest") {
              return (
                <li key={row.id}>
                  <TeamDigestCard
                    row={row}
                    onInteract={() => markRead(row)}
                  />
                </li>
              );
            }
            if (row.kind === "workspace_digest_rollup") {
              return (
                <li key={row.id}>
                  <WorkspaceDigestRollupCard
                    row={row}
                    onInteract={() => markRead(row)}
                  />
                </li>
              );
            }

            const desc = describeNotification(rowAsLike(row));
            const tone = NOTIFICATION_TONE[row.kind] ?? "neutral";
            const unread = !row.readAt;
            return (
              <li
                key={row.id}
                className={cn(
                  "transition-colors",
                  unread ? "bg-emerald-50/40" : "bg-white",
                )}
              >
                <Link
                  href={navTo(row)}
                  onClick={() => markRead(row)}
                  className="flex items-start gap-3 px-5 py-4 hover:bg-gray-50"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-1.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full",
                      TONE_DOT[tone],
                    )}
                  />
                  <div className="flex-1">
                    <p
                      className={cn(
                        "text-sm leading-snug",
                        unread ? "text-gray-900 font-medium" : "text-gray-800",
                      )}
                    >
                      {desc.body}
                    </p>
                    <p suppressHydrationWarning className="mt-0.5 text-xs text-gray-500">
                      {formatActivityTime(new Date(row.createdAt))}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

function rowAsLike(row: LocalNotification): NotificationLikeRow {
  return {
    kind: row.kind,
    payload: row.payload,
    actorName: row.actorName,
    // Fall back to payload-stored title for older rows (the FK column
    // and join landed in migration 20260525040000; pre-existing rows
    // may still carry titles only in payload).
    targetTitle:
      row.targetTitle ??
      (typeof row.payload?.targetTitle === "string"
        ? (row.payload.targetTitle as string)
        : null),
    taskTitle:
      row.taskTitle ??
      (typeof row.payload?.taskTitle === "string"
        ? (row.payload.taskTitle as string)
        : null),
  };
}

function EmptyState() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-20 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-gray-100 text-gray-500">
        <Bell className="h-7 w-7" aria-hidden />
      </div>
      <h2 className="text-lg font-semibold text-gray-900">No notifications</h2>
      <p className="mt-2 max-w-xs text-sm text-gray-600">
        You&apos;re all caught up. Notifications will show up here as your team
        makes progress.
      </p>
    </div>
  );
}
