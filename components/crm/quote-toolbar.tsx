"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Download, MessageCircle, Share2 } from "lucide-react";

import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { setQuoteStatusAction } from "@/app/_actions/quotes";
import { whatsappChatUrl } from "@/lib/crm/constants";
import { QUOTE_STATUS_LABEL, type QuoteStatusValue } from "@/lib/crm/quotes";

export function QuoteToolbar({
  quoteId,
  leadId,
  status,
  phone,
  shareText,
  fileName,
}: {
  quoteId: string;
  leadId: string;
  status: QuoteStatusValue;
  phone: string | null;
  shareText: string;
  fileName: string;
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

  const pdfUrl = `/api/crm/quotes/${quoteId}/pdf`;
  // Fetch the PDF ahead of time so "Share PDF" can hand it to the share
  // sheet immediately (browsers require the share to follow the tap).
  const pdfFile = useRef<File | null>(null);
  const [canShareFile, setCanShareFile] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch(pdfUrl)
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((blob) => {
        if (!alive) return;
        const f = new File([blob], fileName, { type: "application/pdf" });
        pdfFile.current = f;
        setCanShareFile(typeof navigator.canShare === "function" && navigator.canShare({ files: [f] }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pdfUrl, fileName]);

  // Logged with a beacon so it survives the page being backgrounded when
  // WhatsApp or the share sheet opens on a phone.
  function logActivity(body: string) {
    const payload = JSON.stringify({ id: leadId, kind: "whatsapp", body });
    const ok = typeof navigator.sendBeacon === "function" &&
      navigator.sendBeacon("/api/crm/activity", new Blob([payload], { type: "text/plain" }));
    if (!ok) void fetch("/api/crm/activity", { method: "POST", body: payload, keepalive: true }).catch(() => {});
  }

  function markSent() {
    if (status === "draft") void setQuoteStatusAction({ id: quoteId, status: "sent" }).catch(() => {});
    const back = () => {
      if (document.visibilityState === "visible") {
        router.refresh();
        document.removeEventListener("visibilitychange", back);
      }
    };
    document.addEventListener("visibilitychange", back);
    setTimeout(() => router.refresh(), 1500);
  }

  function shareWhatsApp() {
    const url = `${wa ?? "https://wa.me/"}?text=${encodeURIComponent(shareText)}`;
    logActivity("Shared the quote on WhatsApp.");
    markSent();
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function sharePdf() {
    const f = pdfFile.current;
    if (!f) return;
    try {
      await navigator.share({ files: [f], title: fileName, text: shareText });
      logActivity(`Shared the quote PDF (${fileName}).`);
      markSent();
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return; // user cancelled
      showToast({ kind: "error", message: "Couldn't open the share sheet. Use Download PDF instead." });
    }
  }

  return (
    <div className="print:hidden">
      <header className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-3">
        <Link href={`/crm/${leadId}`} aria-label="Back to lead" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 text-lg font-semibold text-gray-900">Quote</h1>
      </header>
      <div className="grid grid-cols-2 gap-2 px-5 pt-3 sm:grid-cols-3">
        <a
          href={`${pdfUrl}?download=1`}
          download={fileName}
          className="flex items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
        >
          <Download className="h-4 w-4" /> Download PDF
        </a>
        {canShareFile ? (
          <button type="button" onClick={sharePdf} className="flex items-center justify-center gap-1.5 rounded-md bg-[#2E7D45] px-3 py-2 text-sm font-medium text-white">
            <Share2 className="h-4 w-4" /> Share PDF
          </button>
        ) : null}
        <button type="button" onClick={shareWhatsApp} className="flex items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm">
          <MessageCircle className="h-4 w-4 text-[#25D366]" /> WhatsApp text
        </button>
      </div>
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
        {canShareFile
          ? "Share PDF sends the quote as a PDF attachment, e.g. straight into a WhatsApp chat."
          : "Download PDF saves the quote; attach it in WhatsApp or email."}
      </p>
    </div>
  );
}
