import Link from "next/link";
import { Paperclip, ScrollText } from "lucide-react";

import { AGREEMENT_STATUS_LABEL, AGREEMENT_STATUS_STYLE, agreementLabel, type AgreementStatus } from "@/lib/agreements/logic";
import { cn } from "@/lib/utils";

export type AgreementSummary = {
  id: string;
  number: number;
  status: AgreementStatus;
  proposalLabel: string | null;
  hasCopy: boolean;
};

// Agreements are created from an accepted proposal (on the proposal screen).
export function AgreementsSection({ agreements, hasAccepted }: { agreements: AgreementSummary[]; hasAccepted: boolean }) {
  return (
    <section className="mt-5 px-5">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Agreements</h2>
      {agreements.length === 0 ? (
        <p className="text-sm text-gray-500">
          {hasAccepted ? "No agreements yet. Open the accepted proposal and tap Create agreement." : "No agreements yet. They're made from an accepted proposal."}
        </p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {agreements.map((a) => (
            <li key={a.id}>
              <Link href={`/crm/agreements/${a.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50">
                <ScrollText className="h-4 w-4 text-gray-400" />
                <span className="flex-1 text-sm font-medium text-gray-900">
                  {agreementLabel(a.number)}
                  {a.proposalLabel ? <span className="ml-1 text-xs font-normal text-gray-500">from {a.proposalLabel}</span> : null}
                </span>
                {a.hasCopy ? <Paperclip className="h-4 w-4 text-gray-400" aria-label="Signed copy attached" /> : null}
                <span className={cn("rounded-full px-2 py-0.5 text-xs", AGREEMENT_STATUS_STYLE[a.status])}>{AGREEMENT_STATUS_LABEL[a.status]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
