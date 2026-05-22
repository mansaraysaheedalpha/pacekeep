import Link from "next/link";
import { Bell } from "lucide-react";

// Pure presentation. Used by client components that already have an unread
// count in scope (passed as a prop from a server page). Keeping this file
// free of `server-only` imports lets it cross into client bundles cleanly.
export function NotificationBellPresentation({
  unread,
  className,
}: {
  unread: number;
  className?: string;
}) {
  const hasUnread = unread > 0;
  const label = unread > 9 ? "9+" : String(unread);
  return (
    <Link
      href="/notifications"
      aria-label={
        hasUnread ? `Notifications (${unread} unread)` : "Notifications"
      }
      className={`relative grid h-10 w-10 place-items-center rounded-full text-gray-700 hover:bg-gray-100 ${className ?? ""}`}
    >
      <Bell className="h-5 w-5" />
      {hasUnread ? (
        <span
          aria-hidden
          className="absolute -right-0.5 -top-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold text-white ring-2 ring-gray-50"
        >
          {label}
        </span>
      ) : null}
    </Link>
  );
}
