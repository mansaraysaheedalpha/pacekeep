import type { Metadata } from "next";

import { getCurrentSession } from "@/lib/auth/session";
import { listTemplates } from "@/lib/agreements/service";
import { AgreementTemplatesScreen } from "@/components/settings/agreement-templates-screen";

export const metadata: Metadata = { title: "Agreement templates" };

export default async function AgreementTemplatesPage() {
  const session = await getCurrentSession();
  if (session.role !== "admin") return <AgreementTemplatesScreen isAdmin={false} templates={[]} />;
  const rows = await listTemplates(session.workspaceId);
  return (
    <AgreementTemplatesScreen
      isAdmin
      templates={rows.map((t) => ({
        id: t.id,
        groupId: t.groupId,
        name: t.name,
        status: t.status,
        version: t.version,
        clauseCount: Array.isArray(t.clauses) ? t.clauses.length : 0,
        updatedAt: t.updatedAt.toISOString(),
      }))}
    />
  );
}
