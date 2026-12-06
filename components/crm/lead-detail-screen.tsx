"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, FileText, FolderKanban, Mail, MessageCircle, Pencil, Phone, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { AssistantButton, askAssistant } from "./assistant-button";
import { ProposalsSection, type ProposalSummary } from "./proposals-section";
import { AgreementsSection, type AgreementSummary } from "./agreements-section";
import { PeopleSection, type ClientContact } from "./people-section";
import { PaymentsSection, type ClientPayment } from "./payments-section";
import { CoachSection, type ClientQualification } from "./coach-section";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { formatActivityTime, formatDueDate } from "@/lib/date";
import {
  deleteLeadAction,
  logLeadActivityAction,
  setLeadStageAction,
} from "@/app/_actions/leads";
import {
  ACTIVITY_LABEL,
  formatMoney,
  LEAD_STAGES,
  LOGGABLE_ACTIVITY,
  STAGE_LABEL,
  STAGE_STYLE,
  whatsappChatUrl,
  type LeadStageValue,
  type LoggableActivityValue,
} from "@/lib/crm/constants";
import type { ClientMember } from "@/components/current-plan/types";
import { LeadFormSheet, type LeadFormValues } from "./lead-form-sheet";
import { WhatsAppSheet } from "./whatsapp-sheet";
import { StartProjectSheet } from "./start-project-sheet";
import type { TemplateContext } from "@/lib/crm/whatsapp-templates";
import {
  quoteNumberLabel,
  QUOTE_STATUS_LABEL,
  QUOTE_STATUS_STYLE,
  type QuoteStatusValue,
} from "@/lib/crm/quotes";

export type ClientQuoteSummary = {
  id: string;
  number: number;
  status: QuoteStatusValue;
  currency: string;
  total: number;
  createdAt: string;
};

export type ClientLead = {
  id: string;
  company: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  industry: string | null;
  source: string | null;
  stage: LeadStageValue;
  value: number | null;
  acceptedValue?: number | null;
  acceptedCurrency?: string | null;
  acceptedFrom?: string | null;
  owner: { id: string; name: string } | null;
  nextFollowUpOn: string | null; // ISO
  nextAction: string | null;
  project: { id: string; title: string } | null;
  notes: string | null;
  lostReason: string | null;
  createdBy: string | null;
};

export type ClientLeadActivity = {
  id: string;
  kind: string;
  body: string | null;
  userName: string | null;
  payload: Record<string, unknown> | null;
  createdAt: string;
};

function activityText(a: ClientLeadActivity): string {
  if (a.kind === "stage_changed" && a.payload) {
    const to = a.payload.to as LeadStageValue | undefined;
    return to ? `Moved to ${STAGE_LABEL[to]}` : "Stage changed";
  }
  return ACTIVITY_LABEL[a.kind] ?? a.kind;
}

export function LeadDetailScreen({
  lead,
  activity,
  members,
  canDelete,
  quotes,
  proposals,
  agreements = [],
  contacts = [],
  payments = [],
  afterPayments,
  sourcePanel,
  teams,
  templateContext,
  qualification = null,
}: {
  lead: ClientLead;
  activity: ClientLeadActivity[];
  members: ClientMember[];
  canDelete: boolean;
  quotes: ClientQuoteSummary[];
  proposals: ProposalSummary[];
  agreements?: AgreementSummary[];
  contacts?: ClientContact[];
  payments?: ClientPayment[];
  afterPayments?: React.ReactNode;
  sourcePanel?: React.ReactNode;
  teams: { id: string; name: string }[];
  templateContext: TemplateContext;
  qualification?: ClientQualification | null;
}) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);
  const [lostReason, setLostReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [waOpen, setWaOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const [nextAction, setNextAction] = useState("");

  const [kind, setKind] = useState<LoggableActivityValue>("note");
  const [body, setBody] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [logError, setLogError] = useState<string | null>(null);

  const wa = lead.phone ? whatsappChatUrl(lead.phone) : null;
  const closed = lead.stage === "won" || lead.stage === "lost";
  const due = lead.nextFollowUpOn && !closed ? formatDueDate(new Date(lead.nextFollowUpOn)) : null;

  async function run(fn: () => Promise<{ ok: boolean; fieldErrors?: Record<string, string | undefined> }>, success?: string) {
    if (busy) return false;
    setBusy(true);
    try {
      const res = await fn();
      if (!res.ok) {
        const msg = res.fieldErrors ? Object.values(res.fieldErrors).find(Boolean) : undefined;
        showToast({ kind: "error", message: msg ?? "Something went wrong." });
        return false;
      }
      if (success) showToast({ kind: "success", message: success });
      router.refresh();
      return true;
    } catch {
      showNetworkErrorToast();
      return false;
    } finally {
      setBusy(false);
    }
  }

  function pickStage(s: LeadStageValue) {
    if (s === lead.stage) return;
    if (s === "lost") {
      setLostOpen(true);
      return;
    }
    void run(() => setLeadStageAction({ id: lead.id, stage: s }), s === "won" ? "Deal won! 🎉" : undefined).then((ok) => {
      if (ok && s === "won" && !lead.project) setProjectOpen(true);
    });
  }

  async function onLog(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) {
      setLogError("Add a short note.");
      return;
    }
    setLogError(null);
    const ok = await run(
      () => logLeadActivityAction({ id: lead.id, kind, body, nextFollowUpOn: followUp, nextAction }),
      "Logged.",
    );
    if (ok) {
      setBody("");
      setFollowUp("");
      setNextAction("");
    }
  }

  const formInitial: LeadFormValues = {
    company: lead.company,
    contactName: lead.contactName ?? "",
    phone: lead.phone ?? "",
    email: lead.email ?? "",
    industry: lead.industry ?? "",
    source: lead.source ?? "",
    value: lead.value !== null ? String(lead.value) : "",
    ownerId: lead.owner?.id ?? "",
    nextFollowUpOn: lead.nextFollowUpOn ? lead.nextFollowUpOn.slice(0, 10) : "",
    nextAction: lead.nextAction ?? "",
    notes: lead.notes ?? "",
  };

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-10 lg:max-w-6xl">
      <header className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-3">
        <Link href="/crm" aria-label="Back to sales" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-gray-900">{lead.company}</h1>
        <button type="button" aria-label="Edit lead" onClick={() => setEditOpen(true)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <Pencil className="h-4 w-4" />
        </button>
        {canDelete ? (
          <button type="button" aria-label="Delete lead" onClick={() => setDeleteOpen(true)} className="grid h-9 w-9 place-items-center rounded-full text-red-600 hover:bg-red-50">
            <Trash2 className="h-4 w-4" />
          </button>
        ) : null}
      </header>

      <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-2">
      <div>
      <section className="px-5 pt-4">
        <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", STAGE_STYLE[lead.stage])}>
          {STAGE_LABEL[lead.stage]}
        </span>
        {lead.stage === "lost" && lead.lostReason ? (
          <p className="mt-2 text-sm text-gray-600">Reason: {lead.lostReason}</p>
        ) : null}

        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-gray-200 bg-white p-4 text-sm">
          <Info label="Contact" value={lead.contactName} />
          <Info label="Owner" value={lead.owner?.name ?? "Unassigned"} />
          <Info label="Industry" value={lead.industry} />
          <Info label="Source" value={lead.source} />
          <Info label="Estimated value" value={lead.value !== null ? formatMoney(lead.value) : null} />
          {lead.acceptedValue != null ? (
            <Info
              label={`Accepted value${lead.acceptedFrom ? ` (${lead.acceptedFrom})` : ""}`}
              value={`${lead.acceptedCurrency ? `${lead.acceptedCurrency} ` : ""}${formatMoney(lead.acceptedValue)}`}
            />
          ) : null}
          <div>
            <dt className="text-xs text-gray-500">Next follow-up</dt>
            <dd className={cn("text-gray-900", due?.tone === "danger" && "text-red-600", due?.tone === "warn" && "text-amber-700")}>
              {due ? due.text : closed ? "—" : "Not set"}
            </dd>
          </div>
          {lead.nextAction && !closed ? (
            <div className="col-span-2">
              <dt className="text-xs text-gray-500">Next action</dt>
              <dd className="text-gray-900">{lead.nextAction}</dd>
            </div>
          ) : null}
        </dl>

        {lead.phone || lead.email ? (
          <div className="mt-3 flex gap-2">
            {lead.phone ? (
              <a href={`tel:${lead.phone}`} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white py-2 text-sm">
                <Phone className="h-4 w-4" /> Call
              </a>
            ) : null}
            {wa ? (
              <button type="button" onClick={() => setWaOpen(true)} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white py-2 text-sm">
                <MessageCircle className="h-4 w-4 text-[#25D366]" /> WhatsApp
              </button>
            ) : null}
            {lead.email ? (
              <a href={`mailto:${lead.email}`} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white py-2 text-sm">
                <Mail className="h-4 w-4" /> Email
              </a>
            ) : null}
          </div>
        ) : null}

        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => askAssistant("Research this lead and save a brief", "research_brief")} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[#2E7D45]/40 bg-white py-2 text-sm text-[#2E7D45]">
            <Search className="h-4 w-4" /> Research
          </button>
          <button type="button" onClick={() => askAssistant("Draft a WhatsApp message for this lead", "draft_message")} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[#2E7D45]/40 bg-white py-2 text-sm text-[#2E7D45]">
            <Sparkles className="h-4 w-4" /> Draft message
          </button>
        </div>

        {lead.notes ? (
          <div className="mt-3 rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Notes / requirements</h2>
            <p className="mt-1 whitespace-pre-wrap text-sm text-gray-800">{lead.notes}</p>
          </div>
        ) : null}
      </section>

      {sourcePanel}
      <PeopleSection leadId={lead.id} contacts={contacts} />
      {!closed ? <CoachSection leadId={lead.id} phone={lead.phone} qualification={qualification} /> : null}

      {lead.stage === "won" ? (
        <section className="mx-5 mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          {lead.project ? (
            <Link href={`/targets/${lead.project.id}`} className="flex items-center gap-2 text-sm font-medium text-emerald-900">
              <FolderKanban className="h-4 w-4" /> Delivery project: {lead.project.title} →
            </Link>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-emerald-900">Deal won. Hand it over to delivery.</p>
              <Button size="sm" onClick={() => setProjectOpen(true)}>Start project</Button>
            </div>
          )}
        </section>
      ) : null}

      </div>
      <div>
      <ProposalsSection leadId={lead.id} proposals={proposals} />

      <AgreementsSection agreements={agreements} hasAccepted={proposals.some((p) => p.status === "accepted")} />

      <PaymentsSection leadId={lead.id} payments={payments} dealValue={lead.value} />
      {afterPayments}

      <section className="mt-5 px-5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Quotes</h2>
          <Link href={`/crm/${lead.id}/quote`} className="flex items-center gap-1 text-sm font-medium text-[#2E7D45]">
            <Plus className="h-4 w-4" /> New quote
          </Link>
        </div>
        {quotes.length === 0 ? (
          <p className="text-sm text-gray-500">No quotes yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {quotes.map((q) => (
              <li key={q.id}>
                <Link href={`/crm/quotes/${q.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50">
                  <FileText className="h-4 w-4 text-gray-400" />
                  <span className="flex-1 text-sm font-medium text-gray-900">{quoteNumberLabel(q.number)}</span>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs", QUOTE_STATUS_STYLE[q.status])}>{QUOTE_STATUS_LABEL[q.status]}</span>
                  <span className="text-sm tabular-nums text-gray-700">{q.currency} {formatMoney(q.total)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      </div>
      </div>

      <section className="mt-5 px-5">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Move to stage</h2>
        <div className="flex flex-wrap gap-2">
          {LEAD_STAGES.map((s) => (
            <button
              key={s}
              type="button"
              disabled={busy}
              onClick={() => pickStage(s)}
              aria-pressed={s === lead.stage}
              className={cn(
                "rounded-full border px-3 py-1 text-sm disabled:opacity-50",
                s === lead.stage ? "border-[#2E7D45] bg-[#2E7D45] text-white" : "border-gray-200 bg-white text-gray-700",
              )}
            >
              {STAGE_LABEL[s]}
            </button>
          ))}
        </div>
      </section>

      <section className="mt-5 px-5">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Log a touchpoint</h2>
        <form onSubmit={onLog} className="space-y-2 rounded-xl border border-gray-200 bg-white p-4">
          <div className="flex flex-wrap gap-2">
            {LOGGABLE_ACTIVITY.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                aria-pressed={k === kind}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs",
                  k === kind ? "border-[#2E7D45] bg-[#2E7D45]/10 text-[#2E7D45]" : "border-gray-200 text-gray-700",
                )}
              >
                {ACTIVITY_LABEL[k]}
              </button>
            ))}
          </div>
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            placeholder="What happened? What did they ask for?"
            aria-label="Touchpoint note"
          />
          {logError ? <p className="text-xs text-red-600">{logError}</p> : null}
          <div>
            <Label htmlFor="log-next-action" className="text-xs text-gray-600">Next action (optional)</Label>
            <Input id="log-next-action" value={nextAction} onChange={(e) => setNextAction(e.target.value)} placeholder="e.g. Call back after board meeting" className="mt-1" />
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Label htmlFor="log-follow-up" className="text-xs text-gray-600">Next follow-up (optional)</Label>
              <Input id="log-follow-up" type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} className="mt-1" />
            </div>
            <Button type="submit" disabled={busy}>Log</Button>
          </div>
        </form>
      </section>

      <section className="mt-5 px-5">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Timeline</h2>
        {activity.length === 0 ? (
          <p className="text-sm text-gray-500">Nothing logged yet.</p>
        ) : (
          <ol className="space-y-3">
            {activity.map((a) => (
              <li key={a.id} className="rounded-xl border border-gray-200 bg-white px-4 py-3">
                <div className="flex items-baseline justify-between gap-2 text-xs text-gray-500">
                  <span className="font-medium text-gray-800">{activityText(a)}</span>
                  <span suppressHydrationWarning>{formatActivityTime(new Date(a.createdAt))}</span>
                </div>
                {a.body ? <p className="mt-1 whitespace-pre-wrap text-sm text-gray-800">{a.body}</p> : null}
                <p className="mt-1 text-xs text-gray-500">{a.userName ?? "Someone"}</p>
              </li>
            ))}
          </ol>
        )}
      </section>

      <LeadFormSheet
        key={JSON.stringify(formInitial)}
        open={editOpen}
        onClose={() => setEditOpen(false)}
        members={members}
        initial={formInitial}
        leadId={lead.id}
      />

      {lead.phone ? (
        <WhatsAppSheet open={waOpen} onClose={() => setWaOpen(false)} leadId={lead.id} phone={lead.phone} context={templateContext} />
      ) : null}

      <StartProjectSheet
        open={projectOpen}
        onClose={() => setProjectOpen(false)}
        leadId={lead.id}
        company={lead.company}
        teams={teams}
        members={members}
        defaultAssigneeId={lead.owner?.id ?? null}
      />

      <Sheet open={lostOpen} onClose={() => setLostOpen(false)} title="Mark as lost">
        <div className="space-y-3">
          <Label htmlFor="lost-reason">Why was it lost? (optional)</Label>
          <Textarea id="lost-reason" rows={3} value={lostReason} onChange={(e) => setLostReason(e.target.value)} />
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => setLostOpen(false)}>Cancel</Button>
            <Button
              className="flex-1"
              disabled={busy}
              onClick={async () => {
                const ok = await run(() => setLeadStageAction({ id: lead.id, stage: "lost", lostReason }));
                if (ok) setLostOpen(false);
              }}
            >
              Mark lost
            </Button>
          </div>
        </div>
      </Sheet>

      <Sheet open={deleteOpen} onClose={() => setDeleteOpen(false)} title="Delete lead?">
        <p className="text-sm text-gray-600">
          This removes {lead.company} and its whole timeline. It can&apos;t be undone.
        </p>
        <div className="mt-4 flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={() => setDeleteOpen(false)}>Cancel</Button>
          <Button
            className="flex-1 bg-red-600 hover:bg-red-700"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await deleteLeadAction({ id: lead.id });
                if (!res.ok) {
                  showToast({ kind: "error", message: res.fieldErrors.form ?? "Couldn't delete." });
                  return;
                }
                showToast({ kind: "success", message: "Lead deleted." });
                router.push("/crm");
              } catch {
                showNetworkErrorToast();
              } finally {
                setBusy(false);
              }
            }}
          >
            Delete
          </Button>
        </div>
      </Sheet>
      <AssistantButton leadId={lead.id} />
    </main>
  );
}

function Info({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="truncate text-gray-900">{value || "—"}</dd>
    </div>
  );
}
