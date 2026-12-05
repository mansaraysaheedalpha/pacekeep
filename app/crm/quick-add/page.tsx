import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getWorkspaceMembers } from "@/lib/db/queries/targets";
import { QuickAddScreen } from "@/components/crm/quick-add-screen";

export const metadata: Metadata = { title: "Quick add leads" };

export default async function QuickAddPage() {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const [members, existing] = await Promise.all([
    getWorkspaceMembers(session.workspaceId),
    prisma.lead.findMany({ where: { workspaceId: session.workspaceId }, select: { company: true }, take: 10000 }),
  ]);
  return (
    <QuickAddScreen
      members={members.map((m) => ({ userId: m.user.id, name: m.user.name, email: m.user.email }))}
      currentUserId={session.userId}
      existingCompanies={existing.map((l) => l.company)}
    />
  );
}
