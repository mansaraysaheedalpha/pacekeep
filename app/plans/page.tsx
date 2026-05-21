import type { Metadata } from "next";

import { getCurrentSession } from "@/lib/auth/session";
import {
  countUnfinishedTargets,
  getAllPlansWithCounts,
} from "@/lib/db/queries/plans";
import { PlansScreen } from "@/components/plans/plans-screen";
import type { PlanCardData } from "@/components/plans/plan-card";

export const metadata: Metadata = { title: "Plans" };

function toCard(p: {
  id: string;
  name: string;
  startsOn: Date;
  endsOn: Date;
  archivedAt: Date | null;
  totalTargets: number;
  doneTargets: number;
}): PlanCardData {
  return {
    id: p.id,
    name: p.name,
    startsOn: p.startsOn.toISOString(),
    endsOn: p.endsOn.toISOString(),
    archivedAt: p.archivedAt ? p.archivedAt.toISOString() : null,
    totalTargets: p.totalTargets,
    doneTargets: p.doneTargets,
  };
}

export default async function PlansPage() {
  const session = await getCurrentSession();
  const { current, upcoming, past } = await getAllPlansWithCounts(session.workspaceId);

  // The "carry-over source" for the New Plan sheet is whichever plan most
  // recently ended (current first, otherwise the latest past plan).
  const carrySource = current ?? past[0] ?? null;
  const unfinished =
    carrySource && carrySource.totalTargets > 0
      ? await countUnfinishedTargets(session.workspaceId, carrySource.id)
      : 0;

  return (
    <PlansScreen
      current={current ? toCard(current) : null}
      upcoming={upcoming.map(toCard)}
      past={past.map(toCard)}
      carryOverSource={
        carrySource
          ? {
              id: carrySource.id,
              name: carrySource.name,
              endsOn: carrySource.endsOn.toISOString(),
              unfinishedCount: unfinished,
            }
          : null
      }
    />
  );
}
