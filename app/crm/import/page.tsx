import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { getWorkspaceMembers } from "@/lib/db/queries/targets";
import { ImportScreen } from "@/components/crm/import-screen";

export const metadata: Metadata = { title: "Import leads" };

export default async function ImportLeadsPage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const members = await getWorkspaceMembers(session.workspaceId);
  return (
    <ImportScreen
      members={members.map((m) => ({ userId: m.user.id, name: m.user.name, email: m.user.email }))}
      currentUserId={session.userId}
    />
  );
}
