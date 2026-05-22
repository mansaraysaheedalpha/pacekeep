// Single source of truth for "what does this activity mean in human words".
// Used by:
//   - TargetDetail's activity log
//   - the notification inbox
//   - push notification body text
//
// The function is pure: pass it the raw row shape, get back a short string.
// Avoid pulling React in here so it's safe in server-only contexts (push,
// cron) and in client components alike.

import type {
  TargetActivityAction,
  TargetStatus,
  NotificationKind,
} from "@prisma/client";

export type ActivityLikeRow = {
  action: TargetActivityAction;
  payload: Record<string, unknown> | null;
  userName?: string | null;
};

const STATUS_LABEL: Record<TargetStatus, string> = {
  todo: "Todo",
  in_progress: "In progress",
  done: "Done",
  blocked: "Blocked",
};

// Read a string field from a JSON payload, tolerating missing/wrong type.
function str(payload: Record<string, unknown> | null, key: string): string | null {
  if (!payload) return null;
  const v = payload[key];
  return typeof v === "string" ? v : null;
}

function obj(
  payload: Record<string, unknown> | null,
  key: string,
): Record<string, unknown> | null {
  if (!payload) return null;
  const v = payload[key];
  if (v && typeof v === "object" && !Array.isArray(v)) {
    return v as Record<string, unknown>;
  }
  return null;
}

export function describeActivity(row: ActivityLikeRow): string {
  const p = row.payload;
  switch (row.action) {
    case "created": {
      const carriedFrom = obj(p, "carriedOverFrom");
      if (carriedFrom) {
        const planName = str(carriedFrom, "planName");
        return planName
          ? `Carried over from ${planName}`
          : "Carried over from a previous plan";
      }
      if (str(p, "source") === "seed") return "Seeded";
      return "Created the target";
    }
    case "status_changed": {
      const from = str(p, "from") as TargetStatus | null;
      const to = str(p, "to") as TargetStatus | null;
      if (to && to in STATUS_LABEL && from && from in STATUS_LABEL) {
        return `Changed status from ${STATUS_LABEL[from]} to ${STATUS_LABEL[to]}`;
      }
      if (to && to in STATUS_LABEL) return `Changed status to ${STATUS_LABEL[to]}`;
      return "Changed status";
    }
    case "assigned": {
      const toName = str(p, "toName") ?? str(p, "userName");
      const to = (p?.to as string | null | undefined) ?? null;
      if (to === null || to === undefined) return "Unassigned the target";
      if (toName) return `Assigned to ${toName}`;
      return "Reassigned the target";
    }
    case "note_added":
      return "Updated the notes";
    case "updated": {
      const carriedTo = obj(p, "carriedOverTo");
      if (carriedTo) {
        const planName = str(carriedTo, "planName");
        return planName
          ? `Carried over to ${planName}`
          : "Carried over to a new plan";
      }
      // Pretty-print common single-field updates.
      const changed = obj(p, "changed");
      if (changed) {
        const keys = Object.keys(changed);
        if (keys.length === 1) {
          if (keys[0] === "title") return "Renamed the target";
          if (keys[0] === "dueDate") return "Changed the due date";
          if (keys[0] === "notes") return "Updated the notes";
        }
      }
      return "Updated the target";
    }
    default:
      return "Updated the target";
  }
}

// Notification → human-readable line. Notifications are *about* targets so we
// take the target title separately; the payload may carry extras like the
// actor's name.
export type NotificationLikeRow = {
  kind: NotificationKind;
  payload: Record<string, unknown> | null;
  actorName: string | null;
  targetTitle: string | null;
};

export function describeNotification(row: NotificationLikeRow): {
  title: string;
  body: string;
} {
  const actor = row.actorName ?? "Someone";
  const title = row.targetTitle ?? "a target";
  switch (row.kind) {
    case "target_assigned":
      return {
        title: "Target assigned",
        body: `${actor} assigned “${title}” to you`,
      };
    case "target_completed_by_other":
      return {
        title: "Target completed",
        body: `${actor} marked “${title}” as done`,
      };
    case "target_due_soon":
      return {
        title: "Due tomorrow",
        body: `“${title}” is due tomorrow`,
      };
    case "target_overdue":
      return {
        title: "Overdue",
        body: `“${title}” is overdue`,
      };
    case "plan_activity":
      return {
        title: "Plan activity",
        body: `${actor} updated “${title}”`,
      };
    default:
      return {
        title: "Notification",
        body: `${actor} made a change`,
      };
  }
}

export const NOTIFICATION_TONE: Record<
  NotificationKind,
  "info" | "success" | "warn" | "danger" | "neutral"
> = {
  target_assigned: "info",
  target_completed_by_other: "success",
  target_due_soon: "warn",
  target_overdue: "danger",
  plan_activity: "neutral",
};
