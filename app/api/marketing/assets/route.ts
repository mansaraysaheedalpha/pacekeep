import { getOptionalSession } from "@/lib/auth/session";
import { MAX_ASSET_BYTES } from "@/lib/marketing/assets/logic";
import { uploadAsset } from "@/lib/marketing/assets/service";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin !== new URL(request.url).origin) return Response.json({ error: "Origin not allowed." }, { status: 403 });
  const session = await getOptionalSession();
  if (!session) return Response.json({ error: "Sign in to upload an asset." }, { status: 401 });

  const body = request.body;
  const length = Number(request.headers.get("content-length"));
  if (!body || length > MAX_ASSET_BYTES) return Response.json({ error: "Choose a file no larger than 4 MB." }, { status: 413 });
  let name: string;
  try {
    name = decodeURIComponent(request.headers.get("x-asset-name") ?? "");
  } catch {
    return Response.json({ error: "Invalid file name." }, { status: 400 });
  }
  if (!name.trim()) return Response.json({ error: "Choose a file to upload." }, { status: 400 });

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_ASSET_BYTES) {
        await reader.cancel();
        return Response.json({ error: "Choose a file no larger than 4 MB." }, { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = await uploadAsset(session, name, Buffer.concat(chunks, size));
  return result.ok ? Response.json(result.data, { status: 201 })
    : Response.json({ error: result.error }, { status: result.status });
}
