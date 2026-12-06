import { shareState } from "@/lib/proposals/logic";
import { proposalPdfResponse } from "@/lib/proposals/pdf";
import { getSharedProposal } from "@/lib/proposals/service";

export const runtime = "nodejs";

// Public: the shared proposal as a PDF, only while its link is valid.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const p = await getSharedProposal(token);
  if (!p || shareState(p) !== "ok") return new Response("This link isn't available.", { status: 404 });
  return proposalPdfResponse(p, new URL(req.url).searchParams.get("download") === "1");
}
