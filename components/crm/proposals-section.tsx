"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSignature, Plus } from "lucide-react";

import { showToast } from "@/components/ui/toast";
import { createProposalAction } from "@/app/_actions/proposals";
import { formatMoney } from "@/lib/crm/constants";
import { PROPOSAL_STATUS_LABEL, PROPOSAL_STATUS_STYLE, proposalLabel, type ProposalStatus } from "@/lib/proposals/logic";
import { cn } from "@/lib/utils";

export type ProposalSummary = {
  id: string;
  number: number;
  version: number;
  status: ProposalStatus;
  currency: string;
  oneOff: number;
  monthly: number;
};

export function ProposalsSection({ leadId, proposals }: { leadId: string; proposals: ProposalSummary[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    const res = await createProposalAction(leadId);
    setBusy(false);
    if (!res.ok) return showToast({ kind: "error", message: res.error });
    router.push(`/crm/proposals/${res.data.id}`);
  }

  return (
    <section className="mt-5 px-5">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Proposals</h2>
        <button type="button" disabled={busy} onClick={() => void create()} className="flex items-center gap-1 text-sm font-medium text-[#2E7D45] disabled:opacity-50">
          <Plus className="h-4 w-4" /> {busy ? "Creating…" : "New proposal"}
        </button>
      </div>
      {proposals.length === 0 ? (
        <p className="text-sm text-gray-500">No proposals yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {proposals.map((p) => (
            <li key={p.id}>
              <Link href={`/crm/proposals/${p.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50">
                <FileSignature className="h-4 w-4 text-gray-400" />
                <span className="flex-1 text-sm font-medium text-gray-900">{proposalLabel(p.number, p.version)}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-xs", PROPOSAL_STATUS_STYLE[p.status])}>{PROPOSAL_STATUS_LABEL[p.status]}</span>
                <span className="text-right text-sm tabular-nums text-gray-700">
                  {p.currency} {formatMoney(p.oneOff)}
                  {p.monthly ? <span className="block text-xs text-gray-500">+ {formatMoney(p.monthly)}/mo</span> : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
