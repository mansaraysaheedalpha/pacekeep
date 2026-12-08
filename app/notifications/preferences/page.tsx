import type { Metadata } from "next";

import { getCurrentSession } from "@/lib/auth/session";
import { getOrCreatePreferences } from "@/lib/db/queries/notifications";
import { PreferencesScreen } from "@/components/notifications/preferences-screen";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Notification preferences" };

export default async function PreferencesPage() {
  const session = await getCurrentSession();
  const prefs = await getOrCreatePreferences(session.userId);

  return (
    <PreferencesScreen
      vapidPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null}
      initialPrefs={{
        pushEnabled: prefs.pushEnabled,
        hasPushSubscription: prefs.pushSubscription !== null,
        notifyTargetAssigned: prefs.notifyTargetAssigned,
        notifyTargetDueSoon: prefs.notifyTargetDueSoon,
        notifyTargetOverdue: prefs.notifyTargetOverdue,
        notifyTargetCompletedByOther: prefs.notifyTargetCompletedByOther,
        notifyCreativeBriefStatus: prefs.notifyCreativeBriefStatus,
        notifyPlanActivity: prefs.notifyPlanActivity,
        notifyTeamDigest: prefs.notifyTeamDigest,
        notifyWorkspaceDigestRollup: prefs.notifyWorkspaceDigestRollup,
      }}
    />
  );
}
