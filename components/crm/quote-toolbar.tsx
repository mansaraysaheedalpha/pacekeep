"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, MessageCircle, Printer } from "lucide-react";

import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { setQuoteStatusAction } from "@/app/_actions/quotes";
import { logLeadActivityAction } from "@/app/_actions/leads";
import { whatsappChatUrl } from "@/lib/crm/constants";
import { QUOTE_STATUS_LABEL, type QuoteStatusValue } from "@/lib/crm/quotes";

export function QuoteToolbar({
  quoteId,
  leadId,
  status,
  phone,
  shareText,
}: {
  quoteId: string;
  leadId: string;
  status: QuoteStatusValue;
  phone: string | null;
  shareText: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const wa = phone ? whatsappChatUrl(phone) : null;

  async function setStatus(s: QuoteStatusValue) {
    if (busy || s === status) return;
    setBusy(true);
    try {
      const res = await setQuoteStatusAction({ id: quoteId, status: s });
      if (!res.ok) return showToast({ kind: "error", message: res.error });
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  async function shareWhatsApp() {
    const url = `${wa ?? "https://wa.me/"}?text=${encodeURIComponent(shareText)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    // Sending the quote on WhatsApp both logs the touchpoint and marks
    // the quote as sent.
    try {
      await logLeadActivityAction({ id: leadId, kind: "whatsapp", body: "Shared the quote on WhatsApp." });
      if (status === "draft") await setQuoteStatusAction({ id: quoteId, status: "sent" });
      router.refresh();
    } catch {
      /* the message itself already opened; logging is best-effort */
    }
  }

  return (
    <div className="print:hidden">
      <header className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-3">
        <Link href={`/crm/${leadId}`} aria-label="Back to lead" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 text-lg font-semibold text-gray-900">Quote</h1>
        <button type="button" onClick={() => window.print()} className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm">
          <Printer className="h-4 w-4" /> Print / PDF
        </button>
        <button type="button" onClick={shareWhatsApp} className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm">
          <MessageCircle className="h-4 w-4 text-[#25D366]" /> WhatsApp
        </button>
      </header>
      <div className="flex flex-wrap items-center gap-2 px-5 pt-3">
        <span className="text-xs text-gray-500">Status:</span>
        {(Object.keys(QUOTE_STATUS_LABEL) as QuoteStatusValue[]).map((s) => (
          <button
            key={s}
            type="button"
            disabled={busy}
            onClick={() => setStatus(s)}
            aria-pressed={s === status}
            className={cn(
              "rounded-full border px-3 py-1 text-xs disabled:opacity-50",
              s === status ? "border-[#2E7D45] bg-[#2E7D45] text-white" : "border-gray-200 bg-white text-gray-700",
            )}
          >
            {QUOTE_STATUS_LABEL[s]}
          </button>
        ))}
      </div>
      <p className="px-5 pt-2 text-xs text-gray-500">
        To send a PDF: tap Print / PDF and choose &ldquo;Save as PDF&rdquo;, then attach it in WhatsApp or email.
      </p>
    </div>
  );
}
