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
          if (keys[0] === "notes") return "Updated the notes";
          if (keys[0] === "endsOn") return "Changed the end date";
          if (keys[0] === "startsOn") return "Changed the start date";
          if (keys[0] === "cadence") return "Changed the cadence";
          if (keys[0] === "teamId") return "Moved to a different team";
        }
      }
      return "Updated the target";
    }
    default:
      return "Updated the target";
  }
}

// Notification → human-readable line. Notifications are *about* a
// target OR a task; we take both titles separately. taskTitle is read
// from the joined task relation (or from `payload.taskTitle` as a
// fallback for older rows that pre-date the FK column). The payload
// may carry extras like the actor's name.
export type NotificationLikeRow = {
  kind: NotificationKind;
  payload: Record<string, unknown> | null;
  actorName: string | null;
  targetTitle: string | null;
  taskTitle?: string | null;
};

export function describeNotification(row: NotificationLikeRow): {
  title: string;
  body: string;
} {
  const actor = row.actorName ?? "Someone";
  const targetTitle = row.targetTitle ?? "a target";
  const taskTitle = row.taskTitle ?? "a task";
  switch (row.kind) {
    case "target_assigned":
      return {
        title: "Target assigned",
        body: `${actor} assigned “${targetTitle}” to you`,
      };
    case "target_completed_by_other":
      return {
        title: "Target completed",
        body: `${actor} marked “${targetTitle}” as done`,
      };
    case "target_due_soon":
      return {
        title: "Due tomorrow",
        body: `“${targetTitle}” is due tomorrow`,
      };
    case "target_overdue":
      return {
        title: "Overdue",
        body: `“${targetTitle}” is overdue`,
      };
    case "creative_brief_status":
       return { title: "Creative brief updated", body: [str(row.payload, "title"), str(row.payload, "status")].filter(Boolean).join(" · ") };
     case "plan_activity":
      return {
        title: "Plan activity",
        body: `${actor} updated “${targetTitle}”`,
      };
    case "task_assigned":
      return {
        title: "Task assigned",
        body: `${actor} assigned “${taskTitle}” to you`,
      };
    case "task_completed_by_other":
      return {
        title: "Task completed",
        body: `${actor} marked “${taskTitle}” as done`,
      };
    case "task_due_soon":
      return {
        title: "Due tomorrow",
        body: `“${taskTitle}” is due tomorrow`,
      };
    case "task_overdue":
      return {
        title: "Overdue",
        body: `“${taskTitle}” is overdue`,
      };
    case "team_digest": {
      const teamName =
        typeof row.payload?.teamName === "string"
          ? (row.payload.teamName as string)
          : "your team";
      const done =
        typeof row.payload?.completedCount === "number"
          ? (row.payload.completedCount as number)
          : 0;
      const blocked =
        typeof row.payload?.blockedCount === "number"
          ? (row.payload.blockedCount as number)
          : 0;
      const overdue =
        typeof row.payload?.overdueCount === "number"
          ? (row.payload.overdueCount as number)
          : 0;
      const bits: string[] = [];
      bits.push(`${done} done`);
      if (blocked > 0) bits.push(`${blocked} blocked`);
      if (overdue > 0) bits.push(`${overdue} overdue`);
      return {
        title: `${teamName} — weekly digest`,
        body: `Last 7 days: ${bits.join(" · ")}`,
      };
    }
    case "workspace_digest_rollup": {
      const workspaceName =
        typeof row.payload?.workspaceName === "string"
          ? (row.payload.workspaceName as string)
          : "your workspace";
      const teams = Array.isArray(row.payload?.teams)
        ? (row.payload.teams as unknown[]).length
        : 0;
      return {
        title: `${workspaceName} — weekly rollup`,
        body: `${teams} ${teams === 1 ? "team" : "teams"} this week`,
      };
    }
    case "lead_follow_up_due": {
      const company =
        typeof row.payload?.company === "string" ? row.payload.company : "a lead";
      const next =
        typeof row.payload?.nextAction === "string" && row.payload.nextAction
          ? ` — ${row.payload.nextAction}`
          : "";
      return { title: "Follow-up due", body: `Follow up with ${company}${next}` };
    }
    case "lead_stale": {
      const company =
        typeof row.payload?.company === "string" ? row.payload.company : "a lead";
      const days =
        typeof row.payload?.daysIdle === "number" ? row.payload.daysIdle : null;
      return {
        title: "Lead going cold",
        body: `No activity on ${company}${days ? ` for ${days} days` : ""}`,
      };
    }
    case "announcement": {
      const raw = typeof row.payload?.body === "string" ? row.payload.body : "";
      const from = typeof row.payload?.authorName === "string" ? row.payload.authorName : actor;
      return {
        title: `Announcement from ${from}`,
        body: raw.length > 140 ? `${raw.slice(0, 137)}...` : raw,
      };
    }
    case "website_enquiry": {
      const company =
        typeof row.payload?.company === "string" ? row.payload.company : "someone";
      const topic =
        typeof row.payload?.topic === "string" && row.payload.topic
          ? ` — ${row.payload.topic}`
          : "";
      return { title: "New website enquiry", body: `${company}${topic}` };
    }
    case "ai_job_done": {
      const title = typeof row.payload?.title === "string" ? row.payload.title : "Your AI research is ready";
      const body = typeof row.payload?.body === "string" ? row.payload.body : "";
      return { title, body };
    }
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
  creative_brief_status: "neutral",
  plan_activity: "neutral",
  // Task counterparts inherit the same tone semantics as their target
  // siblings — see fan-out.ts.
  task_assigned: "info",
  task_completed_by_other: "success",
  task_due_soon: "warn",
  task_overdue: "danger",
  // Weekly digest — informational by default. Could switch to "warn"
  // automatically if the digest payload reports overdue > 0; left
  // neutral for now to avoid stressing admins whose team simply has
  // a few overdue tasks at any given time.
  team_digest: "info",
  workspace_digest_rollup: "info",
  lead_follow_up_due: "warn",
  lead_stale: "danger",
  announcement: "info",
  website_enquiry: "info",
  ai_job_done: "success",
};
