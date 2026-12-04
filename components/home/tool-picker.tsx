import Link from "next/link";
import { Briefcase, ChevronRight, FolderKanban } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { NotificationBellPresentation } from "@/components/notifications/notification-bell-presentation";
import { Wordmark } from "@/components/wordmark";

// Entry screen: Pacekeep holds two tools, so the first thing a signed-in
// person sees is a choice between them, with a live glance at each.

export function ToolPicker({
  workspaceName,
  userName,
  unreadCount,
  projects,
  sales,
}: {
  workspaceName: string;
  userName: string;
  unreadCount: number;
  projects: { percentDone: number; openTasks: number; myOpenTasks: number; overdue: number };
  sales: { openLeads: number; followUpsDue: number; wonThisMonth: number };
}) {
  return (
    <main id="main" tabIndex={-1} className="mx-auto flex min-h-screen max-w-screen-sm flex-col bg-gray-50 px-5 pb-10">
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

      <p className="mt-4 text-sm text-gray-500">{workspaceName}</p>
      <h1 className="text-2xl font-semibold text-gray-900">
        Hi {userName.split(" ")[0]}, where are you working today?
      </h1>

      <ToolCards projects={projects} sales={sales} className="mt-6" />

      <Link href="/settings" className="mt-8 text-center text-sm text-gray-500 underline-offset-2 hover:underline">
        Workspace settings
      </Link>
    </main>
  );
}

export type ToolStats = {
  projects: { percentDone: number; openTasks: number; myOpenTasks: number; overdue: number };
  sales: { openLeads: number; followUpsDue: number; wonThisMonth: number };
};

// The two tool cards with a live glance at each; used by the picker and
// the Today screen.
export function ToolCards({ projects, sales, className }: ToolStats & { className?: string }) {
  return (
    <ul className={`space-y-4 ${className ?? ""}`}>
      <li>
        <Link
          href="/projects"
          className="block rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-[#2E7D45] hover:shadow"
        >
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-xl bg-[#2E7D45]/10 text-[#2E7D45]">
              <FolderKanban className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold text-gray-900">Projects &amp; Targets</h2>
              <p className="text-sm text-gray-500">Plans, targets, tasks and team progress</p>
            </div>
            <ChevronRight className="h-5 w-5 text-gray-400" />
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
            <Stat label="Complete" value={`${projects.percentDone}%`} />
            <Stat label="My open tasks" value={projects.myOpenTasks} />
            <Stat label="Overdue" value={projects.overdue} danger />
          </dl>
        </Link>
      </li>
      <li>
        <Link
          href="/crm"
          className="block rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-[#2E7D45] hover:shadow"
        >
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-xl bg-sky-50 text-sky-700">
              <Briefcase className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold text-gray-900">Sales CRM</h2>
              <p className="text-sm text-gray-500">Leads, pipeline, follow-ups and deals</p>
            </div>
            <ChevronRight className="h-5 w-5 text-gray-400" />
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
            <Stat label="Open leads" value={sales.openLeads} />
            <Stat label="Follow-ups due" value={sales.followUpsDue} danger />
            <Stat label="Won this month" value={sales.wonThisMonth} />
          </dl>
        </Link>
      </li>
    </ul>
  );
}

function Stat({ label, value, danger }: { label: string; value: number | string; danger?: boolean }) {
  const hot = danger && typeof value === "number" && value > 0;
  return (
    <div className="rounded-lg bg-gray-50 px-2 py-2">
      <dt className="text-[11px] text-gray-500">{label}</dt>
      <dd className={hot ? "text-lg font-semibold text-red-600" : "text-lg font-semibold text-gray-900"}>{value}</dd>
    </div>
  );
}
