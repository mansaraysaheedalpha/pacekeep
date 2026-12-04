import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Flame,
  ListChecks,
  Plus,
  Snowflake,
} from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { NotificationBellPresentation } from "@/components/notifications/notification-bell-presentation";
import { Wordmark } from "@/components/wordmark";
import { formatMoney } from "@/lib/crm/constants";
import { formatDueDate } from "@/lib/date";
import type { TodayData, TodayLead, TodayTask } from "@/lib/db/queries/today";
import { Announcements } from "./announcements";
import { ToolCards, type ToolStats } from "./tool-picker";

// The first screen everyone sees: what needs *my* attention today across
// every tool, messages from management, and (for admins) the company at a
// glance. The two tools sit at the bottom.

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
  detail: `${kind === "blocked" ? "Blocked" : kind === "overdue" && t.dueDate ? `Task overdue · ${formatDueDate(new Date(t.dueDate)).text}` : "Task"} · ${t.targetTitle}`,
  tone: kind === "due" ? "normal" : "danger",
});

const leadRow = (l: TodayLead, kind: "due" | "today" | "cold"): Row => ({
  key: `l-${l.id}`,
  href: `/crm/${l.id}`,
  icon: kind === "cold" ? <Snowflake className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />,
  title: l.company,
  detail:
    kind === "cold"
      ? `Going cold · no activity for ${l.daysIdle} days`
      : `${kind === "due" && l.nextFollowUpOn ? `Follow-up ${formatDueDate(new Date(l.nextFollowUpOn)).text.toLowerCase()}` : "Follow-up today"}${l.nextAction ? ` · ${l.nextAction}` : ""}`,
  tone: kind === "today" ? "normal" : kind === "cold" ? "warn" : "danger",
});

const TONE: Record<Row["tone"], string> = {
  danger: "bg-red-50 text-red-600",
  warn: "bg-amber-50 text-amber-700",
  normal: "bg-[#2E7D45]/10 text-[#2E7D45]",
};

function RowList({ rows, max = 6, moreHref }: { rows: Row[]; max?: number; moreHref?: string }) {
  return (
    <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
      {rows.slice(0, max).map((r) => (
        <li key={r.key}>
          <Link href={r.href} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${TONE[r.tone]}`}>{r.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-gray-900">{r.title}</span>
              <span className="block truncate text-xs text-gray-500">{r.detail}</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" />
          </Link>
        </li>
      ))}
      {rows.length > max && moreHref ? (
        <li>
          <Link href={moreHref} className="block px-4 py-2.5 text-center text-sm text-[#2E7D45]">
            +{rows.length - max} more
          </Link>
        </li>
      ) : null}
    </ul>
  );
}

function SectionTitle({ icon, children, count }: { icon: React.ReactNode; children: React.ReactNode; count?: number }) {
  return (
    <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
      {icon} {children}
      {count !== undefined ? <span className="ml-1 rounded-full bg-gray-200 px-1.5 text-[11px] text-gray-700">{count}</span> : null}
    </h2>
  );
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: "danger" | "good" }) {
  return (
    <div className="min-w-0 rounded-xl border border-gray-200 bg-white px-3 py-2.5">
      <div className="truncate text-[11px] text-gray-500">{label}</div>
      <div
        className={`truncate text-lg font-semibold tabular-nums ${
          tone === "danger" ? "text-red-600" : tone === "good" ? "text-[#2E7D45]" : "text-gray-900"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

export function TodayScreen({
  workspaceName,
  userName,
  unreadCount,
  data,
  tools,
  now = new Date(),
}: {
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

  const attention: Row[] = [
    ...data.overdueTasks.map((t) => taskRow(t, "overdue")),
    ...data.followUpsDue.map((l) => leadRow(l, "due")),
    ...data.blockedTasks.map((t) => taskRow(t, "blocked")),
    ...data.goingCold.map((l) => leadRow(l, "cold")),
  ];
  const dueToday: Row[] = [
    ...data.dueTodayTasks.map((t) => taskRow(t, "due")),
    ...data.dueTodayFollowUps.map((l) => leadRow(l, "today")),
  ];
  const c = data.company;

  return (
    <main id="main" tabIndex={-1} className="mx-auto flex w-full min-h-screen max-w-screen-sm flex-col bg-gray-50 px-5 pb-12">
      <header className="flex items-center justify-between py-4">
        <Wordmark />
        <div className="flex items-center gap-1">
          <Link href="/notifications" aria-label="Notifications" className="grid h-10 w-10 place-items-center rounded-full hover:bg-gray-100">
            <NotificationBellPresentation unread={unreadCount} />
          </Link>
          <Link href="/profile" aria-label="Profile" className="grid h-10 w-10 place-items-center rounded-full hover:bg-gray-100">
            <Avatar name={userName} size="sm" />
          </Link>
        </div>
      </header>

      <p className="text-sm text-gray-500">
        {workspaceName} · {dateLabel}
      </p>
      <h1 className="text-2xl font-semibold text-gray-900">
        {greeting}, {userName.split(" ")[0]}
      </h1>

      {/* Needs attention */}
      <section className="mt-5">
        <SectionTitle icon={<Flame className="h-3.5 w-3.5 text-red-500" />} count={attention.length}>
          Needs attention
        </SectionTitle>
        {attention.length === 0 ? (
          <p className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600">
            <CheckCircle2 className="h-4 w-4 text-[#2E7D45]" /> Nothing overdue or stuck. Nice.
          </p>
        ) : (
          <RowList rows={attention} max={6} moreHref="/my-tasks" />
        )}
      </section>

      {/* Due today */}
      <section className="mt-5">
        <SectionTitle icon={<CalendarClock className="h-3.5 w-3.5" />} count={dueToday.length}>
          Due today
        </SectionTitle>
        {dueToday.length === 0 ? (
          <p className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-500">
            Nothing due today.
            {data.thisWeekTasks.length > 0 ? ` ${data.thisWeekTasks.length} more due this week.` : ""}
          </p>
        ) : (
          <RowList rows={dueToday} max={8} moreHref="/my-tasks" />
        )}
      </section>

      {/* Your week */}
      <section className="mt-5">
        <SectionTitle icon={<BarChart3 className="h-3.5 w-3.5" />}>Your week</SectionTitle>
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Tasks done" value={data.week.tasksDone} tone={data.week.tasksDone > 0 ? "good" : undefined} />
          <Stat label="Quotes sent" value={data.week.quotesSent} />
          <Stat label="Deals won" value={data.week.dealsWon} tone={data.week.dealsWon > 0 ? "good" : undefined} />
        </div>
      </section>

      <Announcements items={data.announcements} teams={data.postableTeams} canPostToEveryone={data.canPostToEveryone} />

      {/* Company at a glance (admins) */}
      {c ? (
        <section className="mt-6">
          <SectionTitle icon={<BarChart3 className="h-3.5 w-3.5" />}>Company at a glance</SectionTitle>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label="Work complete" value={`${c.percentDone}%`} tone="good" />
            <Stat label="Overdue tasks" value={c.overdueTasks} tone={c.overdueTasks > 0 ? "danger" : undefined} />
            <Stat label="Blocked tasks" value={c.blocked.length} tone={c.blocked.length > 0 ? "danger" : undefined} />
            <Stat label="Won this week" value={`${c.wonThisWeek.count} · ${formatMoney(c.wonThisWeek.value)}`} tone={c.wonThisWeek.count > 0 ? "good" : undefined} />
            <Stat label={`Open quotes (${c.openQuotesCount})`} value={formatMoney(c.openQuotesValue)} />
            <Stat label="Follow-ups due" value={c.followUpsDueAll} tone={c.followUpsDueAll > 0 ? "danger" : undefined} />
          </div>
          {c.blocked.length > 0 ? (
            <div className="mt-2">
              <RowList
                rows={c.blocked.map((b) => ({
                  key: `cb-${b.id}`,
                  href: `/tasks/${b.id}`,
                  icon: <Ban className="h-4 w-4" />,
                  title: b.title,
                  detail: `Blocked · ${b.assignees.join(", ") || "Unassigned"} · ${b.targetTitle}`,
                  tone: "danger" as const,
                }))}
              />
            </div>
          ) : null}
          <Link href="/progress" className="mt-2 inline-flex items-center gap-1 text-sm text-[#2E7D45]">
            Full progress report <ChevronRight className="h-4 w-4" />
          </Link>
        </section>
      ) : null}

      {/* Quick actions */}
      <section className="mt-6">
        <SectionTitle icon={<Plus className="h-3.5 w-3.5" />}>Quick actions</SectionTitle>
        <div className="grid grid-cols-3 gap-2 text-sm">
          <Link href="/crm?new=1" className="rounded-xl border border-gray-200 bg-white px-2 py-3 text-center font-medium text-gray-800 hover:border-[#2E7D45]">
            Add lead
          </Link>
          <Link href="/my-tasks" className="rounded-xl border border-gray-200 bg-white px-2 py-3 text-center font-medium text-gray-800 hover:border-[#2E7D45]">
            My tasks
          </Link>
          <Link href="/projects" className="rounded-xl border border-gray-200 bg-white px-2 py-3 text-center font-medium text-gray-800 hover:border-[#2E7D45]">
            Projects
          </Link>
        </div>
      </section>

      {/* Tools */}
      <section className="mt-6">
        <SectionTitle icon={<ChevronRight className="h-3.5 w-3.5" />}>Your tools</SectionTitle>
        <ToolCards projects={tools.projects} sales={tools.sales} />
      </section>

      <Link href="/settings" className="mt-8 text-center text-sm text-gray-500 underline-offset-2 hover:underline">
        Workspace settings
      </Link>
    </main>
  );
}
