"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Check, Copy, FileDown, Link2, Lock, Pencil, Plus, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { showToast } from "@/components/ui/toast";
import {
  addProposalItemAction,
  decideDiscountAction,
  newProposalVersionAction,
  removeProposalItemAction,
  setProposalSharingAction,
  setProposalStatusAction,
  updateProposalAction,
  updateProposalItemAction,
} from "@/app/_actions/proposals";
import { createAgreementAction } from "@/app/_actions/agreements";
import { agreementLabel } from "@/lib/agreements/logic";
import { formatMoney } from "@/lib/crm/constants";
import {
  checkPrice,
  convertedListPrice,
  isEditable,
  PROPOSAL_SECTIONS,
  PROPOSAL_STATUS_LABEL,
  PROPOSAL_STATUS_STYLE,
  proposalLabel,
  proposalTotals,
  sendBlocker,
  type ProposalStatus,
  type SectionKey,
  type Sections,
} from "@/lib/proposals/logic";
import { cn } from "@/lib/utils";

type Item = {
  id: string;
  name: string;
  description: string | null;
  billing: string;
  unit: string | null;
  quantity: number;
  listPrice: number;
  packageCurrency: string;
  rate: number;
  priceIsFrom: boolean;
  offerGroup: string | null;
  unitPrice: number;
  adjustReason: string | null;
  approval: string;
};
type Pkg = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  unit: string | null;
  currency: string;
  billing: string;
  priceIsFrom: boolean;
  offerGroup: string | null;
};
type Proposal = {
  id: string;
  number: number;
  version: number;
  status: ProposalStatus;
  currency: string;
  validUntil: string | null;
  sections: Sections;
  sentAt: string | null;
  declineReason: string | null;
  creatorName: string | null;
  shareToken: string | null;
  shareEnabled: boolean;
  shareState: "ok" | "off" | "expired" | "unavailable";
  lead: { id: string; company: string; stage: string };
  items: Item[];
};

const CURRENCIES = ["USD", "SLE", "EUR", "GBP"];

async function undo(id: string) {
  const res = await fetch("/api/assistant/undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
  const d = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  showToast({ kind: res.ok ? "success" : "error", message: res.ok ? (d.message ?? "Undone.") : (d.error ?? "Couldn't undo that.") });
  return res.ok;
}

export function ProposalScreen({
  proposal: p,
  versions,
  packages,
  offers,
  canManage,
  canApprove,
  templates = [],
  agreements = [],
}: {
  proposal: Proposal;
  versions: { id: string; version: number; status: string }[];
  packages: Pkg[];
  offers: { group: string; limit: number; used: number; left: number }[];
  canManage: boolean;
  canApprove: boolean;
  templates?: { id: string; name: string; version: number }[];
  agreements?: { id: string; number: number; status: string }[];
}) {
  const router = useRouter();
  const editable = canManage && isEditable(p.status);
  const [sections, setSections] = useState<Sections>(p.sections);
  const [saved, setSaved] = useState<Sections>(p.sections);
  const [addOpen, setAddOpen] = useState(false);
  const [rate, setRate] = useState("");
  const [editing, setEditing] = useState<Item | null>(null);
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusSheet, setStatusSheet] = useState<null | "sent" | "accepted" | "declined">(null);
  const [declineReason, setDeclineReason] = useState("");
  const [markWon, setMarkWon] = useState(false);
  const [agreeOpen, setAgreeOpen] = useState(false);
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [effective, setEffective] = useState(() => new Date().toISOString().slice(0, 10));
  const [lastUndo, setLastUndo] = useState<{ id: string; label: string } | null>(null);

  useEffect(() => {
    setSections(p.sections);
    setSaved(p.sections);
  }, [p.id, p.sections]);

  const totals = proposalTotals(p.items);
  const blocker = sendBlocker(p.items);
  const money = (v: number) => `${p.currency} ${formatMoney(v)}`;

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

  async function saveSection(key: SectionKey) {
    if ((sections[key] ?? "") === (saved[key] ?? "")) return;
    const res = await updateProposalAction(p.id, { sections: { [key]: sections[key] ?? "" } });
    if (!res.ok) return showToast({ kind: "error", message: res.error });
    setSaved((s) => ({ ...s, [key]: sections[key] }));
  }

  function openEdit(i: Item) {
    setEditing(i);
    setPrice(String(i.unitPrice));
    setQty(String(i.quantity));
    setReason(i.adjustReason ?? "");
  }

  const editCheck = editing ? checkPrice(editing, Number(price), reason) : null;

  async function changeStatus(to: "sent" | "accepted" | "declined" | "expired") {
    const data = await run(() => setProposalStatusAction(p.id, to, { reason: declineReason, markWon }));
    if (!data) return;
    setStatusSheet(null);
    setLastUndo({ id: data.undoId, label: `Marked ${PROPOSAL_STATUS_LABEL[to].toLowerCase()}${data.stage ? `, lead moved to ${data.stage}` : ""}.` });
    for (const w of data.offerWarnings) showToast({ kind: "info", message: w });
  }

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-32">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href={`/crm/${p.lead.id}`} aria-label="Back to lead" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold text-gray-900">{proposalLabel(p.number, p.version)}</h1>
          <p className="truncate text-sm text-gray-500">{p.lead.company}</p>
        </div>
        <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", PROPOSAL_STATUS_STYLE[p.status])}>{PROPOSAL_STATUS_LABEL[p.status]}</span>
      </header>

      {versions.length > 1 ? (
        <div className="mt-3 flex gap-2 overflow-x-auto px-5 text-sm">
          {versions.map((v) => (
            <Link
              key={v.id}
              href={`/crm/proposals/${v.id}`}
              className={cn("shrink-0 rounded-full border px-3 py-1", v.id === p.id ? "border-[#2E7D45] bg-[#2E7D45]/5 text-[#2E7D45]" : "border-gray-200 bg-white text-gray-700")}
            >
              v{v.version} · {PROPOSAL_STATUS_LABEL[v.status as ProposalStatus] ?? v.status}
            </Link>
          ))}
        </div>
      ) : null}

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

      {!isEditable(p.status) ? (
        <div className="mx-5 mt-3 flex gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
          <p>
            {p.status === "declined" && p.declineReason ? `Declined: ${p.declineReason}. ` : ""}
            This version is locked{p.sentAt ? `; it was sent on ${new Date(p.sentAt).toLocaleDateString("en-GB", { timeZone: "UTC" })}` : ""}, so it always shows what the client saw.
            {canManage ? " Create a new version to make changes." : ""}
          </p>
        </div>
      ) : null}

      <section className="mx-5 mt-4 grid grid-cols-2 gap-3 rounded-xl border border-gray-200 bg-white p-3 text-sm">
        <label>
          <span className="text-xs text-gray-500">Currency</span>
          <select
            value={p.currency}
            disabled={!editable || p.items.length > 0}
            onChange={(e) => void run(() => updateProposalAction(p.id, { currency: e.target.value }))}
            className="mt-1 h-10 w-full rounded-md border border-gray-300 bg-white px-2 text-base disabled:bg-gray-50"
          >
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          {editable && p.items.length > 0 ? <span className="mt-0.5 block text-xs text-gray-400">Remove packages to change.</span> : null}
        </label>
        <label>
          <span className="text-xs text-gray-500">Valid until</span>
          <input
            type="date"
            defaultValue={p.validUntil ?? ""}
            disabled={!editable}
            onBlur={(e) => {
              if (e.target.value !== (p.validUntil ?? "")) void run(() => updateProposalAction(p.id, { validUntil: e.target.value || null }));
            }}
            className="mt-1 h-10 w-full rounded-md border border-gray-300 bg-white px-2 text-base disabled:bg-gray-50"
          />
        </label>
      </section>

      <section className="mx-5 mt-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Packages</h2>
          {editable ? (
            <button type="button" onClick={() => setAddOpen(true)} className="flex items-center gap-1 text-sm font-medium text-[#2E7D45]">
              <Plus className="h-4 w-4" /> Add package
            </button>
          ) : null}
        </div>
        {p.items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-gray-300 bg-white px-3 py-3 text-sm text-gray-500">
            No packages yet. Lines come only from saved Service packages, so prices are always ones you've set.
          </p>
        ) : (
          <ul className="space-y-2">
            {p.items.map((i) => {
              const floor = convertedListPrice(i.listPrice, i.rate);
              return (
                <li key={i.id} className={cn("rounded-xl border bg-white px-3 py-2.5", i.approval === "pending" ? "border-amber-300" : i.approval === "rejected" ? "border-red-300" : "border-gray-200")}>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-gray-900">{i.name}</p>
                      <p className="text-xs text-gray-500">
                        {i.billing === "monthly" ? "Monthly" : "One-off"}
                        {i.offerGroup ? ` · ${i.offerGroup}` : ""}
                        {i.packageCurrency !== p.currency ? ` · from ${i.packageCurrency} ${formatMoney(i.listPrice)} at ${i.rate}` : ""}
                      </p>
                    </div>
                    <p className="text-right tabular-nums text-gray-900">
                      {i.quantity > 1 ? `${i.quantity} × ` : ""}
                      {money(i.unitPrice)}
                      {i.unitPrice !== floor ? <span className="block text-xs text-gray-400 line-through">{money(floor)}</span> : null}
                    </p>
                  </div>
                  {i.adjustReason ? <p className="mt-1 text-xs text-gray-600">Reason: {i.adjustReason}</p> : null}
                  {i.approval === "pending" ? (
                    <p className="mt-1 flex items-center gap-1 text-xs font-medium text-amber-700">
                      <AlertTriangle className="h-3.5 w-3.5" /> Waiting for an admin to approve this price.
                    </p>
                  ) : i.approval === "approved" ? (
                    <p className="mt-1 text-xs text-emerald-700">Price approved by an admin.</p>
                  ) : i.approval === "rejected" ? (
                    <p className="mt-1 text-xs font-medium text-red-700">An admin rejected this price. Change it to continue.</p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {editable ? (
                      <>
                        <button type="button" onClick={() => openEdit(i)} className="flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1 text-sm text-gray-700">
                          <Pencil className="h-3.5 w-3.5" /> Price / qty
                        </button>
                        <button
                          type="button"
                          onClick={() => void run(() => removeProposalItemAction(i.id))}
                          className="flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1 text-sm text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Remove
                        </button>
                      </>
                    ) : null}
                    {i.approval === "pending" && canApprove ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void run(() => decideDiscountAction(i.id, true), "Price approved.")}
                          className="flex items-center gap-1 rounded-md bg-[#2E7D45] px-2.5 py-1 text-sm font-medium text-white"
                        >
                          <Check className="h-3.5 w-3.5" /> Approve price
                        </button>
                        <button
                          type="button"
                          onClick={() => void run(() => decideDiscountAction(i.id, false), "Price rejected.")}
                          className="rounded-md border border-red-200 px-2.5 py-1 text-sm text-red-700"
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-gray-200 bg-white px-3 py-2.5">
            <p className="text-xs text-gray-500">One-off total</p>
            <p className="text-lg font-semibold tabular-nums">{money(totals.oneOff)}</p>
          </div>
          <div className="rounded-xl border border-gray-200 bg-white px-3 py-2.5">
            <p className="text-xs text-gray-500">Monthly total</p>
            <p className="text-lg font-semibold tabular-nums">
              {money(totals.monthly)}
              <span className="text-sm font-normal text-gray-500">/mo</span>
            </p>
          </div>
        </div>
        {offers.length ? (
          <p className="mt-2 text-xs text-gray-500">
            Offer slots: {offers.map((o) => `${o.group} ${o.used}/${o.limit} used`).join(" · ")}
          </p>
        ) : null}
      </section>

      <section className="mx-5 mt-4 rounded-xl border border-gray-200 bg-white p-3 text-sm">
        <div className="flex flex-wrap gap-2">
          <a href={`/api/crm/proposals/${p.id}/pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 font-medium text-gray-800">
            <FileDown className="h-4 w-4" aria-hidden /> View PDF
          </a>
          <a href={`/api/crm/proposals/${p.id}/pdf?download=1`} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 font-medium text-gray-800">
            Download
          </a>
        </div>
        {p.status === "draft" ? (
          <p className="mt-2 text-xs text-gray-500">A client link becomes available once the proposal is marked as sent.</p>
        ) : (
          <div className="mt-3 border-t border-gray-100 pt-3">
            <p className="flex items-center gap-1.5 font-medium text-gray-900">
              <Link2 className="h-4 w-4" aria-hidden /> Client link
              <span className="text-xs font-normal text-gray-500">
                {p.shareState === "ok" ? "· on" : p.shareState === "expired" ? "· expired (past valid-until)" : p.shareState === "unavailable" ? "· closed" : "· off"}
              </span>
            </p>
            <p className="mt-1 text-xs text-gray-500">Anyone with the link can read the proposal and download the PDF, until it expires or you turn it off.</p>
            {canManage ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {p.shareEnabled && p.shareToken ? (
                  <>
                    <Button
                      disabled={busy}
                      onClick={async () => {
                        const url = `${window.location.origin}/p/${p.shareToken}`;
                        try {
                          await navigator.clipboard.writeText(url);
                          showToast({ kind: "success", message: "Link copied." });
                        } catch {
                          window.prompt("Copy this link", url);
                        }
                      }}
                    >
                      <Copy className="mr-1.5 h-4 w-4" aria-hidden /> Copy link
                    </Button>
                    <Button variant="ghost" disabled={busy} onClick={() => void run(() => setProposalSharingAction(p.id, "off"), "Link turned off.")}>
                      Turn off
                    </Button>
                    <Button variant="ghost" disabled={busy} onClick={() => void run(() => setProposalSharingAction(p.id, "reset"), "New link made. The old one no longer works.")}>
                      New link
                    </Button>
                  </>
                ) : (
                  <Button disabled={busy} onClick={() => void run(() => setProposalSharingAction(p.id, "on"), "Client link is on.")}>
                    Turn on link
                  </Button>
                )}
              </div>
            ) : null}
          </div>
        )}
      </section>

      <section className="mx-5 mt-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Proposal text</h2>
        {PROPOSAL_SECTIONS.map((s) => (
          <label key={s.key} className="block rounded-xl border border-gray-200 bg-white p-3">
            <span className="flex items-center justify-between text-sm font-medium text-gray-900">
              {s.label}
              {editable && (sections[s.key] ?? "") !== (saved[s.key] ?? "") ? <span className="text-xs font-normal text-gray-400">Saving when you leave the box…</span> : null}
            </span>
            {editable ? (
              <textarea
                value={sections[s.key] ?? ""}
                onChange={(e) => setSections((x) => ({ ...x, [s.key]: e.target.value }))}
                onBlur={() => void saveSection(s.key)}
                maxLength={6000}
                rows={3}
                placeholder={s.hint}
                className="mt-1.5 w-full resize-y rounded-md border border-gray-200 px-2.5 py-2 text-[15px] leading-6"
              />
            ) : (
              <p className="mt-1 whitespace-pre-wrap text-[15px] leading-6 text-gray-700">{sections[s.key] || <span className="text-gray-400">(empty)</span>}</p>
            )}
          </label>
        ))}
      </section>

      {canManage ? (
        <div className="fixed inset-x-0 bottom-16 z-20 mx-auto flex max-w-screen-sm gap-2 border-t border-gray-200 bg-white px-4 py-3">
          {p.status === "draft" ? (
            <Button className="flex-1" disabled={busy} onClick={() => setStatusSheet("sent")}>
              Mark as sent
            </Button>
          ) : p.status === "sent" ? (
            <>
              <Button className="flex-1" disabled={busy} onClick={() => setStatusSheet("accepted")}>
                Accepted
              </Button>
              <Button variant="ghost" className="flex-1" disabled={busy} onClick={() => setStatusSheet("declined")}>
                Declined
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => void changeStatus("expired")}>
                Expired
              </Button>
            </>
          ) : p.status === "accepted" ? (
            <Button className="flex-1" disabled={busy} onClick={() => setAgreeOpen(true)}>
              Create agreement
            </Button>
          ) : null}
          {p.status !== "draft" && !versions.some((v) => v.status === "draft") ? (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                const d = await run(() => newProposalVersionAction(p.id));
                if (d) router.push(`/crm/proposals/${d.id}`);
              }}
            >
              New version
            </Button>
          ) : null}
        </div>
      ) : null}

      {agreements.length ? (
        <section className="mx-5 mt-4 rounded-xl border border-gray-200 bg-white p-3 text-sm">
          <p className="text-xs text-gray-500">Agreements from this proposal</p>
          <ul className="mt-1 space-y-1">
            {agreements.map((a) => (
              <li key={a.id}>
                <Link href={`/crm/agreements/${a.id}`} className="text-[#2E7D45] underline">
                  {agreementLabel(a.number)}
                </Link>{" "}
                <span className="text-gray-500">({a.status})</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Sheet open={agreeOpen} onClose={() => setAgreeOpen(false)} title="Create agreement">
        {templates.length === 0 ? (
          <p className="text-sm text-gray-600">No published agreement template yet. An admin can set one up in Settings → Agreement templates.</p>
        ) : (
          <div className="space-y-3 text-sm text-gray-700">
            <label className="block">
              <span>Template</span>
              <select value={templateId} onChange={(e) => setTemplateId(e.target.value)} className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-2 text-base">
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} (v{t.version})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span>Effective date</span>
              <input type="date" value={effective} onChange={(e) => setEffective(e.target.value)} className="mt-1 h-11 w-full rounded-md border border-gray-300 px-2 text-base" />
            </label>
            <p className="text-xs text-gray-500">Client, prices and company details are filled in from this proposal and your letterhead. You can review everything before sending.</p>
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setAgreeOpen(false)}>
                Cancel
              </Button>
              <Button
                className="flex-1"
                disabled={busy || !templateId}
                onClick={async () => {
                  const d = await run(() => createAgreementAction(p.id, templateId, effective || null));
                  if (d) router.push(`/crm/agreements/${d.id}`);
                }}
              >
                Create draft
              </Button>
            </div>
          </div>
        )}
      </Sheet>

      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title="Add a package">
        {packages.length === 0 ? (
          <p className="text-sm text-gray-600">
            No service packages yet. <Link href="/crm/packages" className="text-[#2E7D45] underline">Add them first</Link>.
          </p>
        ) : (
          <div className="space-y-2">
            {packages.some((k) => k.currency !== p.currency) ? (
              <label className="block text-sm">
                <span className="text-gray-700">Exchange rate for packages in another currency (1 unit = ? {p.currency})</span>
                <input
                  inputMode="decimal"
                  value={rate}
                  onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ""))}
                  placeholder="e.g. 24.5"
                  className="mt-1 h-10 w-full rounded-md border border-gray-300 px-2 text-base"
                />
              </label>
            ) : null}
            <ul className="max-h-[55vh] divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200">
              {packages.map((k) => (
                <li key={k.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const d = await run(() => addProposalItemAction(p.id, k.id, rate ? Number(rate) : null), `Added ${k.name}.`);
                      if (d) setAddOpen(false);
                    }}
                    className="flex w-full items-start gap-2 px-3 py-2.5 text-left hover:bg-gray-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-gray-900">{k.name}</span>
                      <span className="block text-xs text-gray-500">
                        {k.billing === "monthly" ? "Monthly" : "One-off"}
                        {k.offerGroup ? ` · ${k.offerGroup}` : ""}
                      </span>
                    </span>
                    <span className="text-right text-sm tabular-nums text-gray-800">
                      {k.priceIsFrom ? "from " : ""}
                      {k.currency} {formatMoney(k.price)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Sheet>

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing ? editing.name : ""}>
        {editing ? (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const d = await run(() => updateProposalItemAction(editing.id, { unitPrice: Number(price), quantity: Number(qty), reason }));
              if (d) {
                setEditing(null);
                if (d.approval === "pending") showToast({ kind: "info", message: "Saved. An admin needs to approve this price before the proposal can be sent." });
              }
            }}
          >
            <p className="text-sm text-gray-600">
              Package price: {money(convertedListPrice(editing.listPrice, editing.rate))}
              {editing.priceIsFrom ? " (from price: can be raised)" : " (fixed)"}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm">
                <span className="text-gray-700">Price ({p.currency})</span>
                <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} className="mt-1 h-11 w-full rounded-md border border-gray-300 px-2 text-base" />
              </label>
              <label className="text-sm">
                <span className="text-gray-700">Quantity</span>
                <input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} className="mt-1 h-11 w-full rounded-md border border-gray-300 px-2 text-base" />
              </label>
            </div>
            {Number(price) !== convertedListPrice(editing.listPrice, editing.rate) ? (
              <label className="block text-sm">
                <span className="text-gray-700">Reason for the change</span>
                <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Founding partner rate" className="mt-1 h-11 w-full rounded-md border border-gray-300 px-2 text-base" />
              </label>
            ) : null}
            {editCheck && !editCheck.ok ? <p className="text-sm text-red-600">{editCheck.error}</p> : null}
            {editCheck && editCheck.ok && editCheck.approval === "pending" ? (
              <p className="text-sm text-amber-700">This is below the package price, so an admin must approve it.</p>
            ) : null}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" className="flex-1" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" className="flex-1" disabled={busy || !editCheck?.ok}>
                Save
              </Button>
            </div>
          </form>
        ) : null}
      </Sheet>

      <Sheet open={statusSheet !== null} onClose={() => setStatusSheet(null)} title={statusSheet === "sent" ? "Mark as sent" : statusSheet === "accepted" ? "Proposal accepted" : "Proposal declined"}>
        {statusSheet === "sent" ? (
          <div className="space-y-3 text-sm text-gray-700">
            {blocker ? (
              <p className="text-red-600">{blocker}</p>
            ) : (
              <>
                <p>Check every section and price first. Once sent, this version is locked so it always shows what the client saw.</p>
                <p>It&apos;s logged on the lead&apos;s timeline{["prospect", "contacted", "meeting"].includes(p.lead.stage) ? " and the lead moves to Proposal sent" : ""}.</p>
              </>
            )}
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setStatusSheet(null)}>
                Cancel
              </Button>
              <Button className="flex-1" disabled={busy || Boolean(blocker)} onClick={() => void changeStatus("sent")}>
                I&apos;ve reviewed it, mark sent
              </Button>
            </div>
          </div>
        ) : statusSheet === "accepted" ? (
          <div className="space-y-3 text-sm text-gray-700">
            <p>Great news. The lead moves to Negotiation{p.lead.stage === "negotiation" ? " (it's already there)" : ""}.</p>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={markWon} onChange={(e) => setMarkWon(e.target.checked)} className="h-5 w-5 accent-[#2E7D45]" />
              Mark the lead as Won now
            </label>
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setStatusSheet(null)}>
                Cancel
              </Button>
              <Button className="flex-1" disabled={busy} onClick={() => void changeStatus("accepted")}>
                Mark accepted
              </Button>
            </div>
          </div>
        ) : statusSheet === "declined" ? (
          <div className="space-y-3 text-sm text-gray-700">
            <label className="block">
              <span>Why did they decline?</span>
              <input value={declineReason} maxLength={500} onChange={(e) => setDeclineReason(e.target.value)} placeholder="e.g. Budget, timing, chose a competitor" className="mt-1 h-11 w-full rounded-md border border-gray-300 px-2 text-base" />
            </label>
            <p className="text-xs text-gray-500">The lead stays where it is. Mark it Lost from the lead page if the deal is over.</p>
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setStatusSheet(null)}>
                Cancel
              </Button>
              <Button className="flex-1" disabled={busy || declineReason.trim().length < 3} onClick={() => void changeStatus("declined")}>
                Mark declined
              </Button>
            </div>
          </div>
        ) : null}
      </Sheet>
    </main>
  );
}
