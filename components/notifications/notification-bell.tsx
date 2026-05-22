import { countUnreadForUser } from "@/lib/db/queries/notifications";
import { getCurrentSession } from "@/lib/auth/session";
import { NotificationBellPresentation } from "./notification-bell-presentation";

// Server component — fetches its own unread count. Use in places where the
// parent doesn't already have one in scope. Client components should import
// the *Presentation* variant directly and receive the count as a prop.
export async function NotificationBell({
  className,
}: {
  className?: string;
}) {
  const session = await getCurrentSession();
  const unread = await countUnreadForUser({
    workspaceId: session.workspaceId,
    userId: session.userId,
  });
  return <NotificationBellPresentation unread={unread} className={className} />;
}
