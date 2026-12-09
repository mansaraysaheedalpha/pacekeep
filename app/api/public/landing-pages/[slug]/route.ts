import { bearerTokenMatches, isValidSlug } from "@/lib/marketing/landing/logic";
import { getPublishedLandingPage } from "@/lib/marketing/landing/service";

// Public, server-to-server read of a published landing page for tabempa.com.
// Contract: docs/STAGE_4_LANDING_PAGES.md. No session; the bearer
// token is the key (allowed through the proxy in auth.config.ts).
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store", "Content-Type": "application/json" };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
const notFound = () => reply(404, { error: "not_found" });

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const token = process.env.LANDING_PAGES_API_TOKEN;
  const workspaceId = process.env.LANDING_PAGES_WORKSPACE_ID;
  if (!token || !workspaceId) return notFound();
  if (!bearerTokenMatches(request.headers.get("authorization"), token)) return reply(401, { error: "unauthorized" });
  const { slug } = await params;
  if (!isValidSlug(slug)) return notFound();
  const page = await getPublishedLandingPage(workspaceId, slug);
  return page ? reply(200, page) : notFound();
}
