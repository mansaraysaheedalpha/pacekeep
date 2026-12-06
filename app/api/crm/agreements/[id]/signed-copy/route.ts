import { NextResponse } from "next/server";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { uploadSignedChunk } from "@/lib/agreements/service";
import { UPLOAD_CHUNK_BYTES } from "@/lib/agreements/logic";

export const runtime = "nodejs";

// GET  → the signed copy (session only).
// POST → one chunk of an upload: raw bytes in the body, details in the query
//        (?part=0&total=2&name=…&type=…&size=…). Chunks keep each request
//        under the hosting platform's body limit.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  const c = await prisma.agreementSignedCopy.findFirst({
    where: { agreementId: id, complete: true, agreement: { workspaceId: session.workspaceId } },
  });
  if (!c) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(c.data), {
    headers: {
      "Content-Type": c.mimeType,
      "Content-Disposition": `inline; filename="${c.fileName.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await params;
  const q = new URL(req.url).searchParams;
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > UPLOAD_CHUNK_BYTES) return NextResponse.json({ error: "Upload failed. Try again." }, { status: 413 });
  try {
    const bytes = Buffer.from(await req.arrayBuffer());
    const r = await uploadSignedChunk(
      { workspaceId: session.workspaceId, userId: session.userId, role: session.role },
      id,
      { part: Number(q.get("part")), total: Number(q.get("total")), name: q.get("name") ?? "", type: q.get("type") ?? "", size: Number(q.get("size")) },
      bytes,
    );
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json(r.data);
  } catch (e) {
    console.error("[agreements] upload", e);
    return NextResponse.json({ error: "Upload failed. Try again." }, { status: 500 });
  }
}
