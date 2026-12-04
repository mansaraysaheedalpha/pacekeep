"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { whatsappChatUrl } from "@/lib/crm/constants";
import { WHATSAPP_TEMPLATES, type TemplateContext } from "@/lib/crm/whatsapp-templates";

// Pick a template (or write freely), edit, then open WhatsApp with the
// text pre-filled. Opening WhatsApp logs the touchpoint on the lead's
// timeline automatically.
export function WhatsAppSheet({
  open,
  onClose,
  leadId,
  phone,
  context,
}: {
  open: boolean;
  onClose: () => void;
  leadId: string;
  phone: string;
  context: TemplateContext;
}) {
  const router = useRouter();
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const base = whatsappChatUrl(phone);

  function pick(id: string) {
    const t = WHATSAPP_TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    setTemplateId(id);
    setText(t.build(context));
  }

  function send() {
    if (!base) return;
    const url = text.trim() ? `${base}?text=${encodeURIComponent(text)}` : base;
    const label = WHATSAPP_TEMPLATES.find((t) => t.id === templateId)?.label;
    const payload = JSON.stringify({
      id: leadId,
      kind: "whatsapp",
      body: text.trim()
        ? `${label ? `[${label}] ` : ""}${text.trim().slice(0, 1000)}`
        : "Opened a WhatsApp chat.",
    });
    // Queue the log BEFORE opening WhatsApp: on phones the page is
    // backgrounded immediately, which kills ordinary requests. A beacon
    // (or keepalive fetch) is delivered regardless.
    const blob = new Blob([payload], { type: "text/plain" });
    const queued = typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/crm/activity", blob);
    if (!queued) {
      void fetch("/api/crm/activity", { method: "POST", body: payload, keepalive: true }).catch(() => {});
    }
    window.open(url, "_blank", "noopener,noreferrer");
    onClose();
    // Refresh when the user comes back so the new entry shows.
    setTimeout(() => router.refresh(), 800);
    const onBack = () => {
      if (document.visibilityState === "visible") {
        router.refresh();
        document.removeEventListener("visibilitychange", onBack);
      }
    };
    document.addEventListener("visibilitychange", onBack);
  }

  return (
    <Sheet open={open} onClose={onClose} title="Message on WhatsApp">
      {!base ? (
        <p className="text-sm text-red-600">
          This phone number can&apos;t be used for WhatsApp. Include the country code, e.g. +232 76 123456.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {WHATSAPP_TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => pick(t.id)}
                aria-pressed={t.id === templateId}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs",
                  t.id === templateId ? "border-[#2E7D45] bg-[#2E7D45]/10 text-[#2E7D45]" : "border-gray-200 text-gray-700",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <Textarea
            aria-label="Message"
            rows={9}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Pick a template above or type your own message."
          />
          <p className="text-xs text-gray-500">WhatsApp opens with this text ready. It&apos;s logged on the lead&apos;s timeline.</p>
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={onClose}>Cancel</Button>
            <Button className="flex-1" onClick={send}>Open WhatsApp</Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
