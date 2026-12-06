import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { agreementFileName, renderAgreementPdf } from "@/lib/agreements/pdf";
import type { MergeValues } from "@/lib/agreements/logic";

export const runtime = "nodejs";

// GET /api/crm/agreements/:id/pdf → the agreement as a PDF (?download=1 to save).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  const a = await prisma.agreement.findFirst({
    where: { id, workspaceId: session.workspaceId },
    include: { lead: { select: { company: true, contactName: true } }, workspace: { select: { name: true, branding: true } } },
  });
  if (!a) return new Response("Not found", { status: 404 });
  const bytes = await renderAgreementPdf({
    number: a.number, status: a.status, title: a.templateName, clauses: a.clauses, values: (a.mergeValues ?? {}) as MergeValues,
    effectiveDate: a.effectiveDate, lead: a.lead, workspaceName: a.workspace.name, branding: a.workspace.branding,
  });
  const download = new URL(req.url).searchParams.get("download") === "1";
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${agreementFileName(a.number, a.lead.company)}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
