import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { quoteNumberLabel } from "@/lib/crm/quotes";
import { renderQuotePdf } from "@/lib/crm/quote-pdf";

export const runtime = "nodejs";

// GET /api/crm/quotes/:id/pdf → the quotation as a PDF file.
// ?download=1 sends it as an attachment instead of inline.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;

  const q = await prisma.quote.findFirst({
    where: { id, workspaceId: session.workspaceId },
    include: {
      items: { orderBy: { position: "asc" } },
      lead: { select: { company: true, contactName: true, phone: true, email: true } },
      workspace: { select: { name: true, branding: true } },
    },
  });
  if (!q) return new Response("Not found", { status: 404 });

  const bytes = await renderQuotePdf({
    number: q.number,
    currency: q.currency,
    createdAt: q.createdAt,
    validUntil: q.validUntil,
    discount: q.discount,
    taxPercent: q.taxPercent,
    notes: q.notes,
    items: q.items,
    lead: q.lead,
    workspaceName: q.workspace.name,
    branding: q.workspace.branding,
  });

  const safeCompany = q.lead.company.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  const filename = `${quoteNumberLabel(q.number)}-${safeCompany || "quote"}.pdf`;
  const download = new URL(req.url).searchParams.get("download") === "1";
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
