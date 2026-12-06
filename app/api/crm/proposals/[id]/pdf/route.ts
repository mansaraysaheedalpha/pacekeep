import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { proposalPdfResponse } from "@/lib/proposals/pdf";

export const runtime = "nodejs";

// GET /api/crm/proposals/:id/pdf → the proposal as a PDF (?download=1 to save).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  const p = await prisma.proposal.findFirst({
    where: { id, workspaceId: session.workspaceId },
    include: {
      items: { orderBy: { position: "asc" } },
      lead: { select: { company: true, contactName: true, phone: true, email: true } },
      workspace: { select: { name: true, branding: true } },
    },
  });
  if (!p) return new Response("Not found", { status: 404 });
  return proposalPdfResponse(p, new URL(req.url).searchParams.get("download") === "1");
}
