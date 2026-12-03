import { NextResponse } from "next/server";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { STAGE_LABEL } from "@/lib/crm/constants";
import { toCsv } from "@/lib/crm/csv";

export const runtime = "nodejs";

// Download every lead in the current workspace as CSV (opens in Excel
// or Google Sheets).
export async function GET() {
  const session = await getOptionalSession();
  if (!session) return NextResponse.json({ ok: false }, { status: 401 });

  const leads = await prisma.lead.findMany({
    where: { workspaceId: session.workspaceId },
    orderBy: { createdAt: "asc" },
    include: { owner: { select: { name: true } } },
  });
  const d = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : "");
  const csv = toCsv([
    ["Company", "Contact", "Phone", "Email", "Industry", "Source", "Stage", "Deal value", "Owner", "Next follow-up", "Next action", "Lost reason", "Notes", "Created", "Closed"],
    ...leads.map((l) => [
      l.company,
      l.contactName,
      l.phone,
      l.email,
      l.industry,
      l.source,
      STAGE_LABEL[l.stage],
      l.value,
      l.owner?.name ?? "",
      d(l.nextFollowUpOn),
      l.nextAction,
      l.lostReason,
      l.notes,
      d(l.createdAt),
      d(l.closedAt),
    ]),
  ]);

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="leads-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
