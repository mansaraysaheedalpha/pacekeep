import type { Metadata } from "next";

import { formatMoney } from "@/lib/crm/constants";
import { PROPOSAL_SECTIONS, offerNote, proposalLabel, proposalTotals, shareState, type Sections } from "@/lib/proposals/logic";
import { getSharedProposal } from "@/lib/proposals/service";

// Public, read-only view of a proposal for the client. No sign-in; the
// unguessable token is the key. Stops working when sharing is turned
// off, the link is reset, or a sent proposal passes its valid-until date.

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Proposal", robots: { index: false, follow: false } };

const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export default async function SharedProposalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const p = await getSharedProposal(token);
  const state = p ? shareState(p) : "off";
  if (!p || state !== "ok") {
    return (
      <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 text-center">
        <h1 className="text-lg font-semibold text-gray-900">{state === "expired" ? "This proposal has expired" : "This link isn't available"}</h1>
        <p className="mt-2 text-sm text-gray-600">Please contact the person who sent it to you for an up-to-date copy.</p>
      </main>
    );
  }

  const b = p.workspace.branding;
  const company = b?.legalName || p.workspace.name;
  const color = b?.color && /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : "#2E7D45";
  const sections = (p.sections ?? {}) as Sections;
  const t = proposalTotals(p.items);
  const label = proposalLabel(p.number, p.version);
  const block = (key: string) => {
    const body = sections[key as keyof Sections]?.trim();
    if (!body) return null;
    const s = PROPOSAL_SECTIONS.find((x) => x.key === key)!;
    return (
      <section key={key} className="mt-7">
        <h2 className="text-xs font-semibold uppercase tracking-wide" style={{ color }}>{s.label}</h2>
        <p className="mt-2 whitespace-pre-line text-[15px] leading-7 text-gray-800">{body}</p>
      </section>
    );
  };

  return (
    <main id="main" className="mx-auto w-full max-w-2xl px-5 pb-16 pt-8">
      <header className="flex items-start gap-4 border-b-2 pb-5" style={{ borderColor: color }}>
        {b?.logo ? <img src={b.logo} alt="" className="h-12 w-auto max-w-[110px] object-contain" /> : null}
        <div className="min-w-0 flex-1">
          <p className="text-base font-bold uppercase text-[#001854]">{company}</p>
          {b?.tagline ? <p className="text-xs italic" style={{ color }}>{b.tagline}</p> : null}
        </div>
        <div className="text-right">
          <p className="text-lg font-bold" style={{ color }}>PROPOSAL</p>
          <p className="text-sm font-semibold text-gray-900">{label}</p>
        </div>
      </header>

      <div className="mt-5 flex flex-wrap justify-between gap-3 text-sm">
        <div>
          <p className="text-[11px] font-semibold uppercase text-gray-500">Prepared for</p>
          <p className="font-semibold text-gray-900">{p.lead.company}</p>
          {p.lead.contactName ? <p className="text-gray-700">{p.lead.contactName}</p> : null}
        </div>
        <div className="text-right text-gray-700">
          <p>Date: {fmt(p.sentAt ?? p.createdAt)}</p>
          {p.validUntil ? <p>Valid until: {fmt(p.validUntil)}</p> : null}
          {p.status === "accepted" ? <p className="font-semibold text-emerald-700">Accepted</p> : null}
        </div>
      </div>

      {["situation", "solution", "included", "not_included"].map(block)}

      {p.items.length ? (
        <section className="mt-7">
          <h2 className="text-xs font-semibold uppercase tracking-wide" style={{ color }}>Investment</h2>
          <ul className="mt-2 divide-y divide-gray-200 border-y border-gray-200">
            {p.items.map((it) => {
              const per = it.billing === "monthly" ? " / month" : "";
              const note = offerNote(it, p.currency);
              return (
                <li key={it.id} className="flex gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-gray-900">{it.name}{it.quantity > 1 ? ` × ${it.quantity}` : ""}</p>
                    {it.description ? <p className="mt-0.5 text-sm text-gray-600">{it.description}</p> : null}
                    {note ? <p className="mt-0.5 text-sm italic" style={{ color }}>{note}</p> : null}
                  </div>
                  <p className="shrink-0 text-right font-semibold text-gray-900">{p.currency} {formatMoney(it.unitPrice * it.quantity)}{per}</p>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 space-y-1 text-right">
            {t.oneOff || !t.monthly ? <p className="text-base font-bold text-gray-900">Total (one-off): {p.currency} {formatMoney(t.oneOff)}</p> : null}
            {t.monthly ? <p className="text-base font-bold text-gray-900">Monthly: {p.currency} {formatMoney(t.monthly)} / month</p> : null}
          </div>
        </section>
      ) : null}

      {["timeline", "client_responsibilities", "payment_terms", "care_plan", "next_steps"].map(block)}

      <div className="mt-10 flex flex-wrap gap-3">
        <a href={`/p/${token}/pdf?download=1`} className="rounded-lg px-4 py-2.5 text-sm font-semibold text-white" style={{ background: color }}>Download PDF</a>
      </div>

      <footer className="mt-10 border-t border-gray-200 pt-4 text-center text-xs text-gray-500">
        {[company, b?.regNo ? `Reg. No. ${b.regNo}` : null, b?.address?.split("\n").pop()].filter(Boolean).join(" | ")}
        {b?.email || b?.phone ? <p className="mt-1">{[b?.email, b?.phone].filter(Boolean).join(" | ")}</p> : null}
      </footer>
    </main>
  );
}
