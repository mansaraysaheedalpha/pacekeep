import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getOptionalSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { formatMoney } from "@/lib/crm/constants";
import { quoteNumberLabel, quoteTotals, QUOTE_STATUS_LABEL } from "@/lib/crm/quotes";
import { QuoteToolbar } from "@/components/crm/quote-toolbar";
import { Letterhead, LetterheadFooter, brandColor } from "@/components/crm/letterhead";

export const metadata: Metadata = { title: "Quote" };

const fmtDate = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// Printable quotation. The toolbar is hidden when printing, so
// "Print → Save as PDF" produces a clean branded document.
export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getOptionalSession();
  if (!session) redirect("/signin");
  const { id } = await params;

  const quote = await prisma.quote.findFirst({
    where: { id, workspaceId: session.workspaceId },
    include: {
      items: { orderBy: { position: "asc" } },
      lead: { select: { id: true, company: true, contactName: true, phone: true, email: true } },
      workspace: { select: { name: true, branding: true } },
      creator: { select: { name: true, email: true } },
    },
  });
  if (!quote) notFound();

  const brand = { ...(quote.workspace.branding ?? {}), name: quote.workspace.name };
  const accent = brandColor(brand.color);
  const companyName = brand.legalName || quote.workspace.name;
  const t = quoteTotals(quote.items, quote.discount, quote.taxPercent);
  const label = quoteNumberLabel(quote.number);
  const money = (n: number) => `${quote.currency} ${formatMoney(n)}`;
  const shareText = [
    `Hello${quote.lead.contactName ? ` ${quote.lead.contactName.split(" ")[0]}` : ""},`,
    "",
    `Please find our quotation ${label} for ${quote.lead.company}:`,
    ...quote.items.map((i) => `• ${i.description} — ${money(i.quantity * i.unitPrice)}`),
    `Total: ${money(t.total)}`,
    quote.validUntil ? `Valid until ${fmtDate(quote.validUntil)}.` : "",
    "",
    `Kind regards,\n${quote.creator?.name ?? ""}\n${quote.workspace.name}`,
  ]
    .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
    .join("\n");

  return (
    <main className="mx-auto w-full min-h-screen max-w-3xl bg-gray-50 pb-10 print:max-w-none print:bg-white print:pb-0">
      <QuoteToolbar
        quoteId={quote.id}
        leadId={quote.lead.id}
        status={quote.status}
        phone={quote.lead.phone}
        shareText={shareText}
        fileName={`${label}-${quote.lead.company.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "quote"}.pdf`}
      />

      <article className="mx-5 mt-4 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-800 print:m-0 print:rounded-none print:border-0 print:p-0">
        <Letterhead
          b={brand}
          right={
            <>
              <p className="text-2xl font-semibold uppercase tracking-wide" style={{ color: accent }}>Quotation</p>
              <p className="font-medium">{label}</p>
              <p className="text-xs text-gray-500">{QUOTE_STATUS_LABEL[quote.status]}</p>
            </>
          }
        />

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 print:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase text-gray-500">Prepared for</p>
            <p className="font-medium text-gray-900">{quote.lead.company}</p>
            {quote.lead.contactName ? <p>{quote.lead.contactName}</p> : null}
            {quote.lead.phone ? <p>{quote.lead.phone}</p> : null}
            {quote.lead.email ? <p>{quote.lead.email}</p> : null}
          </div>
          <div className="sm:text-right print:text-right">
            <p><span className="text-gray-500">Date: </span>{fmtDate(quote.createdAt)}</p>
            {quote.validUntil ? <p><span className="text-gray-500">Valid until: </span>{fmtDate(quote.validUntil)}</p> : null}
          </div>
        </div>

        <div className="-mx-2 mt-6 overflow-x-auto"><table className="w-full min-w-[420px] border-collapse">
          <thead>
            <tr className="text-left text-xs uppercase text-white print:[-webkit-print-color-adjust:exact]" style={{ backgroundColor: accent }}>
              <th className="px-2 py-2">Description</th>
              <th className="px-2 py-2 text-right">Qty</th>
              <th className="px-2 py-2 text-right">Unit price</th>
              <th className="px-2 py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {quote.items.map((i) => (
              <tr key={i.id} className="border-b border-gray-100 align-top">
                <td className="whitespace-pre-wrap px-2 py-2">{i.description}</td>
                <td className="px-2 py-2 text-right tabular-nums">{i.quantity}</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatMoney(i.unitPrice)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatMoney(i.quantity * i.unitPrice)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>

        <dl className="ml-auto mt-4 w-full max-w-64 space-y-1 tabular-nums">
          <div className="flex justify-between"><dt className="text-gray-500">Subtotal</dt><dd>{money(t.subtotal)}</dd></div>
          {t.discount ? <div className="flex justify-between"><dt className="text-gray-500">Discount</dt><dd>−{money(t.discount)}</dd></div> : null}
          {t.tax ? <div className="flex justify-between"><dt className="text-gray-500">Tax ({quote.taxPercent}%)</dt><dd>{money(t.tax)}</dd></div> : null}
          <div className="flex justify-between border-t-2 border-gray-800 pt-1 text-base font-bold"><dt>Total</dt><dd>{money(t.total)}</dd></div>
        </dl>

        {quote.notes ? (
          <div className="mt-6">
            <p className="text-xs font-semibold uppercase text-gray-500">Terms &amp; notes</p>
            <p className="whitespace-pre-wrap">{quote.notes}</p>
          </div>
        ) : null}

        {brand.signatory ? (
          <div className="mt-10 w-60">
            <div className="border-b border-gray-400 pb-8" />
            <p className="mt-1 text-xs text-gray-700">{brand.signatory}</p>
            <p className="text-xs text-gray-500">{companyName}</p>
          </div>
        ) : null}

        <LetterheadFooter b={brand} footer={brand.footer} />
      </article>
    </main>
  );
}
