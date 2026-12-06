import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { getInvoice } from "@/lib/invoices/service";
import { invoiceFileName, renderInvoicePdf } from "@/lib/invoices/pdf";

export const runtime = "nodejs";

// GET /api/crm/invoices/:id/pdf → the invoice as a PDF (?download=1 to save).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  const inv = await getInvoice(session.workspaceId, id);
  if (!inv) return new Response("Not found", { status: 404 });
  const ws = await prisma.workspace.findUnique({ where: { id: session.workspaceId }, select: { name: true, branding: true } });
  const bytes = await renderInvoicePdf({
    number: inv.number, state: inv.state, currency: inv.currency, issuedOn: inv.issuedOn, dueOn: inv.dueOn, periodStart: inv.periodStart,
    periodEnd: inv.periodEnd, notes: inv.notes, lines: inv.lines, total: inv.total, paid: inv.paid, balance: inv.balance, lead: inv.lead,
    workspaceName: ws?.name ?? "", branding: ws?.branding ?? null,
  });
  const download = new URL(req.url).searchParams.get("download") === "1";
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${invoiceFileName(inv.number, inv.lead.company)}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
