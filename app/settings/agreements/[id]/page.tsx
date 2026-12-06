import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getCurrentSession } from "@/lib/auth/session";
import { getTemplate } from "@/lib/agreements/service";
import { parseClauses } from "@/lib/agreements/logic";
import { AgreementTemplateEditor } from "@/components/settings/agreement-template-editor";

export const metadata: Metadata = { title: "Agreement template" };

export default async function AgreementTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSession();
  if (session.role !== "admin") redirect("/settings/agreements");
  const { id } = await params;
  const t = await getTemplate(session.workspaceId, id);
  if (!t) notFound();
  const parsed = parseClauses(t.clauses);
  return (
    <AgreementTemplateEditor
      template={{ id: t.id, name: t.name, status: t.status, version: t.version, clauses: parsed.ok ? parsed.clauses : [] }}
    />
  );
}
