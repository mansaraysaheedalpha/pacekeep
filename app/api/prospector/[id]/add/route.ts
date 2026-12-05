import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { runTool } from "@/lib/assistant/tools";
import type { Prospect } from "@/lib/assistant/prospector";

type Ctx = { params: Promise<{ id: string }> };

// Adds the ticked prospects as leads (each one can be undone).
export async function POST(req: Request, { params }: Ctx) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await params;
  const body = z.object({ indices: z.array(z.number().int().min(0).max(49)).min(1).max(50) }).safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Tick at least one business." }, { status: 400 });

  const s = await prisma.prospectSearch.findFirst({ where: { id, workspaceId: session.workspaceId, userId: session.userId } });
  if (!s || s.status !== "done") return NextResponse.json({ error: "That search isn't ready." }, { status: 404 });
  const data = (s.results ?? { prospects: [] }) as { prospects: Prospect[]; note: string | null };
  const picked = [...new Set(body.data.indices)].filter((i) => data.prospects[i] && !data.prospects[i].leadId && !data.prospects[i].inCrm);
  if (picked.length === 0) return NextResponse.json({ error: "Those are already added." }, { status: 400 });

  const ctx = { workspaceId: session.workspaceId, userId: session.userId, isAdmin: session.role === "admin" };
  const out = await runTool(
    "add_leads",
    {
      leads: picked.map((i) => {
        const p = data.prospects[i];
        const notes = [p.why, p.area ? `Area: ${p.area}` : "", p.website ? `Website: ${p.website}` : "", p.sources.length ? `Sources: ${p.sources.join(", ")}` : ""]
          .filter(Boolean)
          .join("\n");
        return {
          company: p.name, contact_name: null, phone: p.phone, email: p.email, industry: p.industry,
          source: "Prospector", value: null, notes: notes.slice(0, 2000),
        };
      }),
    },
    ctx,
  );
  if (out.isError) return NextResponse.json({ error: "Couldn't add them. Try again." }, { status: 500 });

  const r = out.result as { added: { id: string; company: string }[]; skipped_already_in_crm: string[] };
  for (const i of picked) {
    const p = data.prospects[i];
    const a = r.added.find((x) => x.company === p.name.trim());
    if (a) p.leadId = a.id;
    else if (r.skipped_already_in_crm.includes(p.name)) p.inCrm = true;
  }
  await prisma.prospectSearch.update({ where: { id }, data: { results: data } });
  revalidatePath("/crm", "layout");
  return NextResponse.json({ results: data, added: r.added.length, actions: out.actions ?? [] });
}
