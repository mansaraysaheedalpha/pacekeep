import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getExperiment } from "@/lib/opportunities/service";
import { ExperimentEditor } from "@/components/crm/experiment-editor";

export const metadata: Metadata = { title: "Sales experiment" };

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

export default async function ExperimentPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const { id } = await params;
  const [exp, leads] = await Promise.all([
    id === "new" ? null : getExperiment(session.workspaceId, id),
    prisma.lead.findMany({ where: { workspaceId: session.workspaceId }, select: { id: true, company: true, stage: true }, orderBy: { updatedAt: "desc" }, take: 1000 }),
  ]);
  if (id !== "new" && !exp) notFound();
  return (
    <ExperimentEditor
      id={exp?.id ?? null}
      initial={{
        name: exp?.name ?? "",
        hypothesis: exp?.hypothesis ?? "",
        segment: exp?.segment ?? "",
        channel: exp?.channel ?? "whatsapp",
        method: exp?.method ?? "",
        startedOn: day(exp?.startedOn),
        endsOn: day(exp?.endsOn),
        status: exp?.status ?? "planned",
        resultNotes: exp?.resultNotes ?? "",
        outcome: exp?.outcome ?? null,
        leadIds: exp?.leads.map((l) => l.id) ?? [],
      }}
      leads={leads}
      isAdmin={session.role === "admin"}
    />
  );
}
