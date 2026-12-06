import "server-only";

// Web Push send-side.
//
// VAPID config comes from env. If keys aren't set (e.g. local dev without a
// keypair generated), we no-op gracefully so the rest of the app stays
// functional — push is progressive enhancement, the inbox is source of truth.
//
// 410 Gone from the push service means the user's subscription has been
// invalidated by the browser (e.g. they uninstalled the PWA). We clear the
// stored subscription so we stop trying.

import webpush, { type PushSubscription } from "web-push";
import { prisma } from "@/lib/db/prisma";
import { clearPushSubscription } from "@/lib/db/queries/notifications";
import {
  describeNotification,
  type NotificationLikeRow,
} from "@/lib/activity/describe";
import type { NotificationKind, Notification } from "@prisma/client";

const PUBLIC = process.env.VAPID_PUBLIC_KEY;
const PRIVATE = process.env.VAPID_PRIVATE_KEY;
const SUBJECT = process.env.VAPID_SUBJECT;

// "unknown" — haven't tried yet
// "ready"   — keys parsed, push is live
// "absent"  — env vars missing (push silently no-ops; inbox still works)
// "invalid" — env vars present but webpush couldn't parse them; we log once
//             and stop trying so we don't spam the logs on every push.
type VapidState = "unknown" | "ready" | "absent" | "invalid";
let vapidState: VapidState = "unknown";

function ensureVapidConfigured(): boolean {
  if (vapidState === "ready") return true;
  if (vapidState === "absent" || vapidState === "invalid") return false;
  if (!PUBLIC || !PRIVATE || !SUBJECT) {
    vapidState = "absent";
    return false;
  }
  try {
    webpush.setVapidDetails(SUBJECT, PUBLIC, PRIVATE);
    vapidState = "ready";
    return true;
  } catch (err) {
    console.error("[push] VAPID setup failed — push disabled this process", err);
    vapidState = "invalid";
    return false;
  }
}

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag?: string;
  unreadCount?: number;
};

export async function sendPushToUser(
  userId: string,
  payload: PushPayload,
): Promise<void> {
  if (!ensureVapidConfigured()) return;

  const prefs = await prisma.notificationPreferences.findUnique({
    where: { userId },
    select: { pushEnabled: true, pushSubscription: true },
  });
  if (!prefs || !prefs.pushEnabled || !prefs.pushSubscription) return;

  const subscription = prefs.pushSubscription as unknown as PushSubscription;
  const body = JSON.stringify(payload);

  try {
    await webpush.sendNotification(subscription, body, {
      TTL: 60 * 60 * 24, // 24 hours — older pushes are stale anyway.
    });
  } catch (err) {
    const status =
      typeof err === "object" && err !== null && "statusCode" in err
        ? (err as { statusCode?: number }).statusCode
        : undefined;
    if (status === 404 || status === 410) {
      // Subscription is dead — clear it so we don't retry on the next push.
      await clearPushSubscription(userId);
      return;
    }
    // Don't crash the host action on push failure. Log and move on.
    console.error("[push] send failed", { userId, status, err });
  }
}

// Compose a payload from a notification row + the recipient's current unread
// count. Used by `dispatchPushForNotifications`.
function payloadForNotification(
  n: Notification,
  unreadCount: number,
): PushPayload {
  const payload = (n.payload as Record<string, unknown> | null) ?? null;
  const targetTitle =
    typeof payload?.targetTitle === "string" ? payload.targetTitle : null;
  // Task title comes from payload only here — Notification (the bare
  // model row) has no task join. Fan-out helpers stash it in payload
  // exactly so push can render it without an extra query.
  const taskTitle =
    typeof payload?.taskTitle === "string" ? payload.taskTitle : null;
  const actorName =
    typeof payload?.actorName === "string" ? payload.actorName : null;
  const row: NotificationLikeRow = {
    kind: n.kind as NotificationKind,
    payload,
    actorName,
    targetTitle,
    taskTitle,
  };
  const described = describeNotification(row);
  // Task notifications still resolve to the parent target's page —
  // tasks live there in the UI today. When a per-task detail route
  // lands, switch on n.taskId first.
  const leadId = typeof payload?.leadId === "string" ? payload.leadId : null;
  const ownUrl = typeof payload?.url === "string" && payload.url.startsWith("/") && !payload.url.startsWith("//") ? payload.url : null;
  const url = n.kind === "announcement"
    ? "/"
    : ownUrl
    ? ownUrl
    : leadId
    ? `/crm/${leadId}`
    : n.targetId
    ? `/targets/${n.targetId}`
    : n.planId
      ? `/plans/${n.planId}`
      : "/notifications";
  return {
    title: described.title,
    body: described.body,
    url,
    tag: `notif:${n.id}`,
    unreadCount,
  };
}

// Fire-and-forget dispatch after a mutation commits. Never throws — push
// failures must not affect the calling action's return value.
export async function dispatchPushForNotifications(
  notifications: Notification[],
): Promise<void> {
  if (notifications.length === 0) return;
  // Group by recipient so we can compute one unread count per user.
  const byUser = new Map<string, Notification[]>();
  for (const n of notifications) {
    const arr = byUser.get(n.userId) ?? [];
    arr.push(n);
    byUser.set(n.userId, arr);
  }

  await Promise.allSettled(
    Array.from(byUser.entries()).map(async ([userId, rows]) => {
      // Device-global count — the home-screen badge is one number across all
      // the user's workspaces. The bell badge inside the app is per-workspace
      // by design (you only see notifications for the workspace you're in);
      // they're intentionally different numbers.
      const unreadCount = await prisma.notification.count({
        where: { userId, readAt: null },
      });
      for (const n of rows) {
        await sendPushToUser(userId, payloadForNotification(n, unreadCount));
      }
    }),
  );
}
