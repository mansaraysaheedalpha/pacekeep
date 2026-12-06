"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, FileDown, Lock, Paperclip, Pencil, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { showToast } from "@/components/ui/toast";
import { removeSignedCopyAction, setAgreementStatusAction, updateAgreementAction } from "@/app/_actions/agreements";
import { uploadSignedCopy } from "@/components/crm/signed-copy-upload";
import {
  AGREEMENT_STATUS_LABEL,
  AGREEMENT_STATUS_STYLE,
  agreementLabel,
  agreementSendBlocker,
  fieldsIn,
  isAgreementEditable,
  MERGE_FIELDS,
  resolveText,
  unresolvedFields,
  wonOffer,
  type AgreementStatus,
  type Clause,
  type MergeValues,
} from "@/lib/agreements/logic";
import { cn } from "@/lib/utils";

type Agreement = {
  id: string;
  number: number;
  status: AgreementStatus;
  templateName: string;
  templateVersion: number;
  clauses: Clause[];
  values: MergeValues;
  effectiveDate: string | null;
  startDate: string | null;
  sentAt: string | null;
  signedAt: string | null;
  signedNote: string | null;
  cancelReason: string | null;
  creatorName: string | null;
  proposal: { id: string; label: string } | null;
  lead: { id: string; company: string; stage: string };
  copy: { fileName: string; mimeType: string; size: number } | null;
};

async function undo(id: string) {
  const res = await fetch("/api/assistant/undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
  const d = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  showToast({ kind: res.ok ? "success" : "error", message: res.ok ? (d.message ?? "Undone.") : (d.error ?? "Couldn't undo that.") });
  return res.ok;
}

const fieldLabel = (k: string) => MERGE_FIELDS.find((f) => f.key === k)?.label ?? k;

export function AgreementScreen({ agreement: a, canManage }: { agreement: Agreement; canManage: boolean }) {
  const router = useRouter();
  const editable = canManage && isAgreementEditable(a.status);
  const [busy, setBusy] = useState(false);
  const [values, setValues] = useState<MergeValues>(a.values);
  const [editing, setEditing] = useState<string | null>(null);
  const [draftBody, setDraftBody] = useState("");
  const [sheet, setSheet] = useState<null | "sent" | "signed" | "cancelled" | "attach">(null);
  const [reason, setReason] = useState("");
  const [noCopy, setNoCopy] = useState(false);
  const [note, setNote] = useState("");
  const [markWon, setMarkWon] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [lastUndo, setLastUndo] = useState<{ id: string; label: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => setValues(a.values), [a.id, a.values]);

  const usedFields = [...new Set(a.clauses.flatMap((c) => fieldsIn(`${c.heading}\n${c.body}`)))];
  const missing = unresolvedFields(a.clauses, a.values);
  const blocker = agreementSendBlocker({ clauses: a.clauses, values: a.values, effectiveDate: a.effectiveDate });

  async function run<T>(fn: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>, success?: string): Promise<T | null> {
    setBusy(true);
    try {
      const res = await fn();
      if (!res.ok) {
        showToast({ kind: "error", message: res.error });
        return null;
      }
      if (success) showToast({ kind: "success", message: success });
      router.refresh();
      return res.data;
    } catch {
      showToast({ kind: "error", message: "You seem to be offline. Try again." });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function saveValue(k: string) {
    if ((values[k] ?? "") === (a.values[k] ?? "")) return;
    await run(() => updateAgreementAction(a.id, { values: { [k]: values[k] ?? "" } }));
  }

  async function changeStatus(to: "sent" | "signed" | "cancelled") {
    const d = await run(() => setAgreementStatusAction(a.id, to, { reason, noCopy: noCopy && !a.copy, note, markWon }));
    if (!d) return;
    setSheet(null);
    setLastUndo({ id: d.undoId, label: `Marked ${AGREEMENT_STATUS_LABEL[to].toLowerCase()}${d.stage ? ", lead moved to Won" : ""}.` });
  }

  async function pickFile(f: File | undefined) {
    if (!f) return;
    setProgress(0);
    const err = await uploadSignedCopy(a.id, f, setProgress);
    setProgress(null);
    if (fileRef.current) fileRef.current.value = "";
    if (err) return showToast({ kind: "error", message: err });
    showToast({ kind: "success", message: "Signed copy uploaded." });
    setNoCopy(false);
    if (sheet === "attach") setSheet(null);
    router.refresh();
  }

  const fileInput = (
    <input ref={fileRef} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => void pickFile(e.target.files?.[0])} />
  );

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-32">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href={`/crm/${a.lead.id}`} aria-label="Back to lead" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold text-gray-900">{agreementLabel(a.number)}</h1>
          <p className="truncate text-sm text-gray-500">{a.lead.company}</p>
        </div>
        <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", AGREEMENT_STATUS_STYLE[a.status])}>{AGREEMENT_STATUS_LABEL[a.status]}</span>
      </header>

      {lastUndo ? (
        <div className="mx-5 mt-3 flex items-center gap-2 rounded-xl bg-gray-900 px-3 py-2.5 text-sm text-white">
          <span className="flex-1">{lastUndo.label}</span>
          <button
            type="button"
            className="font-semibold underline"
            onClick={async () => {
              if (await undo(lastUndo.id)) {
                setLastUndo(null);
                router.refresh();
              }
            }}
          >
            Undo
          </button>
          <button type="button" aria-label="Dismiss" onClick={() => setLastUndo(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <section className="mx-5 mt-4 space-y-1 rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-700">
        <p>
          {a.templateName} <span className="text-gray-400">(template v{a.templateVersion})</span>
        </p>
        {a.proposal ? (
          <p>
            From proposal{" "}
            <Link href={`/crm/proposals/${a.proposal.id}`} className="text-[#2E7D45] underline">
              {a.proposal.label}
            </Link>
          </p>
        ) : null}
        {a.status === "signed" && a.signedAt ? <p>Signed on {new Date(a.signedAt).toLocaleDateString("en-GB", { timeZone: "UTC" })}.{a.signedNote ? ` ${a.signedNote}` : ""}</p> : null}
        {a.status === "cancelled" && a.cancelReason ? <p>Cancelled: {a.cancelReason}</p> : null}
        <div className="flex flex-wrap gap-3 pt-1">
          <a href={`/api/crm/agreements/${a.id}/pdf`} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-medium text-[#2E7D45]">
            <FileDown className="h-4 w-4" /> View PDF
          </a>
          <a href={`/api/crm/agreements/${a.id}/pdf?download=1`} className="flex items-center gap-1 font-medium text-[#2E7D45]">
            Download
          </a>
          {a.copy ? (
            <a href={`/api/crm/agreements/${a.id}/signed-copy`} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-medium text-[#2E7D45]">
              <Paperclip className="h-4 w-4" /> Signed copy
            </a>
          ) : null}
        </div>
      </section>

      {!isAgreementEditable(a.status) ? (
        <div className="mx-5 mt-3 flex gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
          <p>This agreement is locked{a.sentAt ? `; it was sent on ${new Date(a.sentAt).toLocaleDateString("en-GB", { timeZone: "UTC" })}` : ""}, so it always shows what the client saw.</p>
        </div>
      ) : null}

      {a.status === "draft" && missing.length ? (
        <div className="mx-5 mt-3 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>Fill in the highlighted fields below before sending.</p>
        </div>
      ) : null}

      <section className="mx-5 mt-4 grid grid-cols-2 gap-3 rounded-xl border border-gray-200 bg-white p-3 text-sm">
        <label>
          <span className="text-xs text-gray-500">Effective date</span>
          <input
            type="date"
            disabled={!editable}
            defaultValue={a.effectiveDate ?? ""}
            onBlur={(e) => e.target.value !== (a.effectiveDate ?? "") && void run(() => updateAgreementAction(a.id, { effectiveDate: e.target.value || null }))}
            className="mt-1 h-10 w-full rounded-md border border-gray-300 px-2 text-base disabled:bg-gray-50"
          />
        </label>
        <label>
          <span className="text-xs text-gray-500">Start date</span>
          <input
            type="date"
            disabled={!editable}
            defaultValue={a.startDate ?? ""}
            onBlur={(e) => e.target.value !== (a.startDate ?? "") && void run(() => updateAgreementAction(a.id, { startDate: e.target.value || null }))}
            className="mt-1 h-10 w-full rounded-md border border-gray-300 px-2 text-base disabled:bg-gray-50"
          />
        </label>
      </section>

      {usedFields.length ? (
        <section className="mx-5 mt-4 rounded-xl border border-gray-200 bg-white p-3 text-sm">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Details filled in</h2>
          <div className="mt-2 space-y-2">
            {usedFields.map((k) => {
              const isMissing = missing.includes(k);
              const auto = k.startsWith("agreement.");
              return (
                <label key={k} className="block">
                  <span className={cn("text-xs", isMissing ? "font-medium text-amber-800" : "text-gray-500")}>
                    {fieldLabel(k)} <code className="text-[11px] text-gray-400">{`{{${k}}}`}</code>
                  </span>
                  {editable && !auto && k !== "proposal.items" ? (
                    <input
                      value={values[k] ?? ""}
                      maxLength={2000}
                      onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))}
                      onBlur={() => void saveValue(k)}
                      className={cn("mt-1 h-10 w-full rounded-md border px-2 text-base", isMissing ? "border-amber-400 bg-amber-50" : "border-gray-300")}
                    />
                  ) : (
                    <p className="mt-0.5 whitespace-pre-wrap text-gray-800">{a.values[k] || <span className="text-amber-700">(missing)</span>}</p>
                  )}
                </label>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="mx-5 mt-4 space-y-3">
        {a.clauses.map((c, n) => (
          <div key={c.id} className="rounded-xl border border-gray-200 bg-white p-3">
            <div className="flex items-center gap-2">
              <h3 className="flex-1 text-sm font-semibold text-gray-900">
                {n + 1}. {resolveText(c.heading, a.values)}
              </h3>
              {c.locked ? (
                <Lock className="h-4 w-4 text-gray-400" aria-label="Locked by the template" />
              ) : editable && editing !== c.id ? (
                <button
                  type="button"
                  aria-label="Edit clause"
                  onClick={() => {
                    setEditing(c.id);
                    setDraftBody(c.body);
                  }}
                  className="grid h-8 w-8 place-items-center rounded-full hover:bg-gray-100"
                >
                  <Pencil className="h-4 w-4 text-gray-500" />
                </button>
              ) : null}
            </div>
            {editing === c.id ? (
              <div className="mt-2 space-y-2">
                <textarea value={draftBody} onChange={(e) => setDraftBody(e.target.value)} rows={10} maxLength={8000} className="w-full rounded-md border border-gray-300 p-2 text-[15px] leading-6" />
                <p className="text-xs text-gray-500">Keep {"{{fields}}"} as they are; they're filled in automatically.</p>
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={async () => {
                      const d = await run(() => updateAgreementAction(a.id, { clauses: [{ id: c.id, body: draftBody }] }), "Clause saved.");
                      if (d) setEditing(null);
                    }}
                  >
                    Save
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mt-1 whitespace-pre-wrap text-[15px] leading-6 text-gray-700">{resolveText(c.body, a.values)}</p>
            )}
          </div>
        ))}
      </section>

      {fileInput}

      {canManage && a.status !== "cancelled" && !(a.status === "signed" && a.copy) ? (
        <div className="fixed inset-x-0 bottom-16 z-20 mx-auto flex max-w-screen-sm gap-2 border-t border-gray-200 bg-white px-4 py-3">
          {a.status === "draft" ? (
            <Button className="flex-1" disabled={busy} onClick={() => setSheet("sent")}>
              Mark as sent
            </Button>
          ) : null}
          {a.status === "draft" || a.status === "sent" ? (
            <>
              <Button variant={a.status === "draft" ? "secondary" : "primary"} className="flex-1" disabled={busy} onClick={() => setSheet("signed")}>
                Mark signed
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => setSheet("cancelled")}>
                Cancel
              </Button>
            </>
          ) : null}
          {a.status === "signed" && !a.copy ? (
            <Button className="flex-1" disabled={busy || progress !== null} onClick={() => fileRef.current?.click()}>
              {progress !== null ? `Uploading… ${progress}%` : "Attach signed copy"}
            </Button>
          ) : null}
        </div>
      ) : null}

      <Sheet
        open={sheet !== null}
        onClose={() => setSheet(null)}
        title={sheet === "sent" ? "Mark as sent" : sheet === "signed" ? "Agreement signed" : sheet === "cancelled" ? "Cancel agreement" : ""}
      >
        {sheet === "sent" ? (
          <div className="space-y-3 text-sm text-gray-700">
            {blocker ? <p className="text-red-600">{blocker}</p> : <p>Check every clause and detail first. Once sent, the agreement is locked. It&apos;s logged on the lead&apos;s timeline.</p>}
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setSheet(null)}>
                Back
              </Button>
              <Button className="flex-1" disabled={busy || Boolean(blocker)} onClick={() => void changeStatus("sent")}>
                I&apos;ve reviewed it, mark sent
              </Button>
            </div>
          </div>
        ) : sheet === "signed" ? (
          <div className="space-y-3 text-sm text-gray-700">
            {blocker ? <p className="text-red-600">{blocker}</p> : null}
            {a.copy ? (
              <div className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2">
                <Paperclip className="h-4 w-4 text-gray-400" />
                <span className="min-w-0 flex-1 truncate">{a.copy.fileName}</span>
                <button type="button" className="text-xs text-red-600 underline" disabled={busy} onClick={() => void run(() => removeSignedCopyAction(a.id))}>
                  Remove
                </button>
              </div>
            ) : (
              <>
                <Button variant="secondary" className="w-full" disabled={busy || progress !== null || noCopy} onClick={() => fileRef.current?.click()}>
                  {progress !== null ? `Uploading… ${progress}%` : "Upload signed copy (PDF or photo)"}
                </Button>
                <p className="text-xs text-gray-500">Photos are shrunk on your phone before uploading. Max 10 MB.</p>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={noCopy} onChange={(e) => setNoCopy(e.target.checked)} className="h-5 w-5 accent-[#2E7D45]" />
                  Signed on paper, no copy to upload
                </label>
                {noCopy ? (
                  <input value={note} maxLength={480} onChange={(e) => setNote(e.target.value)} placeholder="Where is the paper copy? e.g. Office file" className="h-11 w-full rounded-md border border-gray-300 px-2 text-base" />
                ) : null}
              </>
            )}
            {wonOffer(a.lead.stage) ? (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={markWon} onChange={(e) => setMarkWon(e.target.checked)} className="h-5 w-5 accent-[#2E7D45]" />
                Also move the lead to Won
              </label>
            ) : null}
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setSheet(null)}>
                Back
              </Button>
              <Button
                className="flex-1"
                disabled={busy || progress !== null || Boolean(blocker) || (!a.copy && !(noCopy && note.trim().length >= 3))}
                onClick={() => void changeStatus("signed")}
              >
                Mark signed
              </Button>
            </div>
          </div>
        ) : sheet === "cancelled" ? (
          <div className="space-y-3 text-sm text-gray-700">
            <label className="block">
              <span>Why is it cancelled?</span>
              <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Client changed plans" className="mt-1 h-11 w-full rounded-md border border-gray-300 px-2 text-base" />
            </label>
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setSheet(null)}>
                Back
              </Button>
              <Button className="flex-1" disabled={busy || reason.trim().length < 3} onClick={() => void changeStatus("cancelled")}>
                Cancel agreement
              </Button>
            </div>
          </div>
        ) : null}
      </Sheet>
    </main>
  );
}
