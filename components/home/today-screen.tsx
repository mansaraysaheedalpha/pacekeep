import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  FileText,
  FolderKanban,
  Megaphone,
  HelpCircle,
  ListChecks,
  Plus,
  Receipt,
  Snowflake,
} from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { NotificationBellPresentation } from "@/components/notifications/notification-bell-presentation";
import { Wordmark } from "@/components/wordmark";
import { formatMoney } from "@/lib/crm/constants";
import { cn } from "@/lib/utils";
import { formatDueDate } from "@/lib/date";
import type { TodayData, TodayLead, TodayTask } from "@/lib/db/queries/today";
import { Announcements } from "./announcements";
import { GuideTourCard } from "./guide-tour-card";
import type { ToolStats } from "./tool-picker";

// The first screen everyone sees. Built to fit about one phone screen on
// a normal day: the tools, then one prioritised "Your day" list (problems
// first, then today), announcements, one line for the week, and for
// admins a compact company strip. Empty sections collapse to one line.

type Row = {
  key: string;
  href: string;
  icon: React.ReactNode;
  title: string;
  detail: string;
  tone: "danger" | "warn" | "normal";
};

const taskRow = (t: TodayTask, kind: "overdue" | "blocked" | "due"): Row => ({
  key: `t-${t.id}`,
  href: `/tasks/${t.id}`,
  icon:
    kind === "blocked" ? <Ban className="h-4 w-4" /> : kind === "overdue" ? <AlertTriangle className="h-4 w-4" /> : <ListChecks className="h-4 w-4" />,
  title: t.title,
  detail: `${
    kind === "blocked"
      ? t.blockedReason ? `Blocked: ${t.blockedReason}` : "Blocked"
      : kind === "overdue" && t.dueDate
        ? `Overdue · ${formatDueDate(new Date(t.dueDate)).text}`
        : "Task due today"
  } · ${t.targetTitle}`,
  tone: kind === "due" ? "normal" : "danger",
});

const leadRow = (l: TodayLead, kind: "due" | "today" | "cold"): Row => ({
  key: `l-${l.id}`,
  href: `/crm/${l.id}`,
  icon: kind === "cold" ? <Snowflake className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />,
  title: l.company,
  detail:
    kind === "cold"
      ? `Going cold · ${l.daysIdle} days quiet`
      : `${kind === "due" ? "Follow-up overdue" : "Follow-up today"}${l.nextAction ? ` · ${l.nextAction}` : ""}`,
  tone: kind === "today" ? "normal" : kind === "cold" ? "warn" : "danger",
});

const TONE: Record<Row["tone"], string> = {
  danger: "bg-red-50 text-red-600",
  warn: "bg-amber-50 text-amber-700",
  normal: "bg-[#2E7D45]/10 text-[#2E7D45]",
};

const MAX_ROWS = 4;

function RowList({ rows, moreHref }: { rows: Row[]; moreHref: string }) {
  return (
    <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
      {rows.slice(0, MAX_ROWS).map((r) => (
        <li key={r.key}>
          <Link href={r.href} className="flex items-center gap-3 px-3 py-2.5 hover:bg-gray-50">
            <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${TONE[r.tone]}`}>{r.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-gray-900">{r.title}</span>
              <span className="block truncate text-xs text-gray-500">{r.detail}</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" />
          </Link>
        </li>
      ))}
      {rows.length > MAX_ROWS ? (
        <li>
          <Link href={moreHref} className="block px-3 py-2 text-center text-sm font-medium text-[#2E7D45]">
            +{rows.length - MAX_ROWS} more
          </Link>
        </li>
      ) : null}
    </ul>
  );
}

function H2({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-1.5 flex items-center justify-between">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{children}</h2>
      {right}
    </div>
  );
}

function ToolButton({
  href,
  icon,
  label,
  badge,
  badgeLabel,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  badge: number;
  badgeLabel: string;
}) {
  return (
    <Link
      href={href}
      className="relative flex min-w-0 items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2.5 shadow-sm hover:border-[#2E7D45]"
    >
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#2E7D45]/10 text-[#2E7D45]">{icon}</span>
      <span className="min-w-0 truncate text-sm font-semibold text-gray-900">{label}</span>
      {badge > 0 ? (
        <span
          aria-label={`${badge} ${badgeLabel}`}
          className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-red-600 px-1.5 text-center text-[11px] font-semibold leading-5 text-white"
        >
          {badge}
        </span>
      ) : null}
    </Link>
  );
}

// One compact cell in a strip of numbers.
function Mini({ label, value, tone }: { label: string; value: string | number; tone?: "danger" | "good" }) {
  return (
    <div className="min-w-0 px-2 py-1.5">
      <div
        className={`truncate text-base font-semibold tabular-nums ${
          tone === "danger" ? "text-red-600" : tone === "good" ? "text-[#2E7D45]" : "text-gray-900"
        }`}
      >
        {value}
      </div>
      <div className="truncate text-[11px] text-gray-500">{label}</div>
    </div>
  );
}

export function TodayScreen({
  workspaceName,
  userName,
  unreadCount,
  data,
  approvals = [],
  moneyRows = [],
  tools,
  newcomer = false,
  now = new Date(),
}: {
  newcomer?: boolean;
  approvals?: { id: string; label: string; company: string; lines: number }[];
  /** Overdue invoices, founding-rate ends, renewals, clients at their update limit. */
  moneyRows?: { key: string; href: string; kind: "overdue" | "founding" | "renewal" | "limit"; title: string; detail: string }[];
  workspaceName: string;
  userName: string;
  unreadCount: number;
  data: TodayData;
  tools: ToolStats;
  now?: Date;
}) {
  const hour = now.getUTCHours(); // Sierra Leone is UTC+0
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const dateLabel = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

  // One prioritised list: problems first, then what's due today.
  const rows: Row[] = [
    ...approvals.map(
      (a): Row => ({
        key: `p-${a.id}`,
        href: `/crm/proposals/${a.id}`,
        icon: <FileText className="h-4 w-4" />,
        title: `${a.company} · ${a.label}`,
        detail: `Price change${a.lines === 1 ? "" : "s"} waiting for your approval`,
        tone: "warn",
      }),
    ),
    ...moneyRows.filter((m) => m.kind === "overdue").map((m): Row => ({ ...m, icon: <Receipt className="h-4 w-4" />, tone: "danger" })),
    ...data.overdueTasks.map((t) => taskRow(t, "overdue")),
    ...data.followUpsDue.map((l) => leadRow(l, "due")),
    ...data.blockedTasks.map((t) => taskRow(t, "blocked")),
    ...data.dueTodayTasks.map((t) => taskRow(t, "due")),
    ...data.dueTodayFollowUps.map((l) => leadRow(l, "today")),
    ...moneyRows.filter((m) => m.kind !== "overdue").map((m): Row => ({ ...m, icon: <CalendarClock className="h-4 w-4" />, tone: m.kind === "limit" ? "normal" : "warn" })),
    ...data.goingCold.map((l) => leadRow(l, "cold")),
  ];
  const urgent = approvals.length + data.overdueTasks.length + data.followUpsDue.length + data.blockedTasks.length;
  const w = data.week;
  const c = data.company;

  return (
    <main id="main" tabIndex={-1} className="mx-auto flex w-full min-h-screen max-w-screen-sm flex-col bg-gray-50 px-5 pb-10">
      <header className="flex items-center justify-between py-3">
        <Wordmark />
        <div className="flex items-center gap-1">
          <Link href="/guide" aria-label="Guide: how to use Pacekeep" className="grid h-10 w-10 place-items-center rounded-full text-gray-600 hover:bg-gray-100">
            <HelpCircle className="h-5 w-5" />
          </Link>
          <Link href="/notifications" aria-label="Notifications" className="grid h-10 w-10 place-items-center rounded-full hover:bg-gray-100">
            <NotificationBellPresentation unread={unreadCount} />
          </Link>
          <Link href="/profile" aria-label="Profile" className="grid h-10 w-10 place-items-center rounded-full hover:bg-gray-100">
            <Avatar name={userName} size="sm" />
          </Link>
        </div>
      </header>

      <p className="truncate text-xs text-gray-500">
        {workspaceName} · {dateLabel}
      </p>
      <h1 className="text-xl font-semibold text-gray-900">
        {greeting}, {userName.split(" ")[0]}
      </h1>

      {newcomer ? <GuideTourCard /> : null}

      <nav aria-label="Tools" className="mt-3 grid grid-cols-3 gap-2">
        <ToolButton
          href="/projects"
          icon={<FolderKanban className="h-4 w-4" />}
          label="Projects"
          badge={tools.projects.overdue}
          badgeLabel="overdue tasks"
        />
        <ToolButton
          href="/crm"
          icon={<Briefcase className="h-4 w-4" />}
          label="Sales CRM"
          badge={tools.sales.followUpsDue}
          badgeLabel="follow-ups due"
        />
        <ToolButton href="/marketing" icon={<Megaphone className="h-4 w-4" />} label="Marketing" badge={0} badgeLabel="" />
      </nav>

      {/* Your day */}
      <section className="mt-5" aria-labelledby="day-h">
        <H2
          right={
            <div className="flex flex-wrap justify-end gap-3 text-xs font-medium text-[#2E7D45]">
              <Link
                href="/crm?due=1"
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5",
                  tools.sales.followUpsDue > 0 ? "border-red-200 bg-red-50 text-red-700" : "border-[#2E7D45]/30",
                )}
              >
                Follow-ups due{tools.sales.followUpsDue > 0 ? ` · ${tools.sales.followUpsDue}` : ""}
              </Link>
              <Link href="/crm/quick-add" className="inline-flex items-center gap-0.5">
                <Plus className="h-3.5 w-3.5" /> Quick add leads
              </Link>
              <Link href="/my-tasks">My tasks</Link>
            </div>
          }
        >
          <span id="day-h">
            Your day{rows.length > 0 ? ` · ${rows.length}` : ""}
            {urgent > 0 ? <span className="ml-1 text-red-600">({urgent} urgent)</span> : null}
          </span>
        </H2>
        {rows.length === 0 ? (
          <p className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-600">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2E7D45]" />
            All clear for today.
            {data.thisWeekTasks.length > 0 ? (
              <Link href="/my-tasks" className="ml-auto shrink-0 text-xs text-[#2E7D45]">
                {data.thisWeekTasks.length} due this week
              </Link>
            ) : null}
          </p>
        ) : (
          <RowList rows={rows} moreHref="/my-tasks" />
        )}
      </section>

      {data.staleFacts > 0 ? (
        <Link
          href="/settings/company-facts"
          className="mt-4 block rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          {data.staleFacts === 1 ? "1 company fact needs" : `${data.staleFacts} company facts need`} a review ›
        </Link>
      ) : null}
      <Announcements items={data.announcements} teams={data.postableTeams} canPostToEveryone={data.canPostToEveryone} />

      {/* Your week: one line */}
      <p className="mt-5 text-xs text-gray-500">
        <span className="font-semibold uppercase tracking-wide">This week:</span>{" "}
        <span className={w.tasksDone > 0 ? "font-medium text-[#2E7D45]" : ""}>{w.tasksDone} tasks done</span> ·{" "}
        {w.quotesSent} quotes sent ·{" "}
        <span className={w.dealsWon > 0 ? "font-medium text-[#2E7D45]" : ""}>{w.dealsWon} deals won</span>
      </p>

      {/* Company strip (admins) */}
      {c ? (
        <section className="mt-5" aria-labelledby="co-h">
          <H2
            right={
              <Link href="/progress" className="inline-flex items-center text-xs font-medium text-[#2E7D45]">
                Progress <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            }
          >
            <span id="co-h">Company</span>
          </H2>
          <div className="grid grid-cols-3 divide-x divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
            <Mini label="Complete" value={`${c.percentDone}%`} tone="good" />
            <Mini label="Overdue" value={c.overdueTasks} tone={c.overdueTasks > 0 ? "danger" : undefined} />
            <Mini label="Blocked" value={c.blocked.length} tone={c.blocked.length > 0 ? "danger" : undefined} />
            <Mini label="Won this week" value={c.wonThisWeek.count > 0 ? formatMoney(c.wonThisWeek.value) : 0} tone={c.wonThisWeek.count > 0 ? "good" : undefined} />
            <Mini label={`Open quotes (${c.openQuotesCount})`} value={formatMoney(c.openQuotesValue)} />
            <Mini label="Follow-ups due" value={c.followUpsDueAll} tone={c.followUpsDueAll > 0 ? "danger" : undefined} />
          </div>
          {c.blocked.length > 0 ? (
            <div className="mt-2">
              <RowList
                moreHref="/progress"
                rows={c.blocked.map((b) => ({
                  key: `cb-${b.id}`,
                  href: `/tasks/${b.id}`,
                  icon: <Ban className="h-4 w-4" />,
                  title: b.title,
                  detail: `Blocked${b.blockedReason ? `: ${b.blockedReason}` : ""} · ${b.assignees.join(", ") || "Unassigned"}`,
                  tone: "danger" as const,
                }))}
              />
            </div>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
