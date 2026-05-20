// Date helpers. All "date-only" values are stored as UTC midnight to match
// Postgres DATE columns coming back through Prisma.

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function todayUtc(now: Date = new Date()): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

export function startOfUtcDay(d: Date): Date {
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
}

export function diffDaysUtc(a: Date, b: Date): number {
  return Math.round(
    (startOfUtcDay(a).getTime() - startOfUtcDay(b).getTime()) / MS_PER_DAY,
  );
}

// Days remaining inclusive of today. Returns a positive number if the plan is
// still active, 0 on the last day, and a negative number once it has ended.
export function daysRemainingInPlan(endsOn: Date, now: Date = new Date()): number {
  return diffDaysUtc(endsOn, todayUtc(now));
}

export type RelativeDateLabel = {
  text: string;
  tone: "neutral" | "warn" | "danger";
};

// Relative label for a due date. "in 3 days", "Due today", "Overdue 2 days".
// `now` is injectable for testability and rendering on the server.
export function formatDueDate(
  dueDate: Date,
  now: Date = new Date(),
): RelativeDateLabel {
  const days = diffDaysUtc(dueDate, todayUtc(now));
  if (days < 0) {
    const n = Math.abs(days);
    return { text: `Overdue ${n} ${n === 1 ? "day" : "days"}`, tone: "danger" };
  }
  if (days === 0) return { text: "Due today", tone: "warn" };
  if (days === 1) return { text: "Due tomorrow", tone: "warn" };
  if (days <= 7) return { text: `in ${days} days`, tone: "warn" };
  return { text: `in ${days} days`, tone: "neutral" };
}

// "May 19 – Jun 18, 2026"
export function formatDateRange(startsOn: Date, endsOn: Date): string {
  const sameYear = startsOn.getUTCFullYear() === endsOn.getUTCFullYear();
  const start = startsOn.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const end = endsOn.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  if (!sameYear) {
    const startWithYear = startsOn.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
    return `${startWithYear} – ${end}`;
  }
  return `${start} – ${end}`;
}

// Returns [start, end] of a 7-day window starting at today (inclusive).
export function dueThisWeekRange(now: Date = new Date()): [Date, Date] {
  const start = todayUtc(now);
  const end = new Date(start.getTime() + 7 * MS_PER_DAY);
  return [start, end];
}

export function isDueThisWeek(dueDate: Date | null, now: Date = new Date()): boolean {
  if (!dueDate) return false;
  const [start, end] = dueThisWeekRange(now);
  const day = startOfUtcDay(dueDate).getTime();
  return day >= start.getTime() && day <= end.getTime();
}

// Activity-log timestamp formatting. "Just now" / "5 minutes ago" / "2 hours ago" / "Mar 14".
export function formatActivityTime(when: Date, now: Date = new Date()): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - when.getTime()) / 1000));
  if (seconds < 45) return "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ${days === 1 ? "day" : "days"} ago`;
  return when.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year:
      when.getUTCFullYear() !== now.getUTCFullYear() ? "numeric" : undefined,
  });
}

// Initials for an avatar: "Saheed Mansaray" → "SM"; "Blessing" → "B".
export function initialsForName(name: string | null | undefined): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 1).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

export function firstName(name: string | null | undefined): string {
  if (!name) return "Unassigned";
  return name.trim().split(/\s+/)[0] ?? "Unassigned";
}
