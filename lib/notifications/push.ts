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

let vapidConfigured = false;
function ensureVapidConfigured(): boolean {
  if (vapidConfigured) return true;
  if (!PUBLIC || !PRIVATE || !SUBJECT) return false;
  webpush.setVapidDetails(SUBJECT, PUBLIC, PRIVATE);
  vapidConfigured = true;
  return true;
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
  const actorName =
    typeof payload?.actorName === "string" ? payload.actorName : null;
  const row: NotificationLikeRow = {
    kind: n.kind as NotificationKind,
    payload,
    actorName,
    targetTitle,
  };
  const described = describeNotification(row);
  const url = n.targetId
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
      const unreadCount = await prisma.notification.count({
        where: { userId, readAt: null },
      });
      for (const n of rows) {
        await sendPushToUser(userId, payloadForNotification(n, unreadCount));
      }
    }),
  );
}
