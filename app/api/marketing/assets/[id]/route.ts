import { z } from "zod";
import { getOptionalSession } from "@/lib/auth/session";
import { assetDisposition } from "@/lib/marketing/assets/logic";
import { downloadAsset } from "@/lib/marketing/assets/service";

export const runtime = "nodejs";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) return Response.json({ error: "Sign in to download assets." }, { status: 401 });
  const id = z.uuid().safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Asset not found." }, { status: 404 });
  const result = await downloadAsset(session, id.data);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  const asset = result.data;
  return new Response(asset.body, {
    headers: {
      "Content-Type": asset.contentType,
      "Content-Length": String(asset.sizeBytes),
      "Content-Disposition": assetDisposition(asset.name),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
