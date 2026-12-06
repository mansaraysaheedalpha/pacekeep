import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getCurrentSession } from "@/lib/auth/session";
import { getIntegrationsView } from "@/lib/inbound/service";
import { IntegrationsScreen } from "@/components/settings/integrations-screen";

export const metadata: Metadata = { title: "Integrations" };

export default async function IntegrationsPage() {
  const session = await getCurrentSession();
  if (session.role !== "admin") redirect("/settings");
  const [view, h] = await Promise.all([getIntegrationsView(session.workspaceId), headers()]);
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return (
    <IntegrationsScreen {...view} endpointUrl={`${proto}://${host}/api/inbound/website-lead`}
      calUrl={`${proto}://${host}/api/inbound/cal-booking?key=YOUR_KEY`}
    />
  );
}
