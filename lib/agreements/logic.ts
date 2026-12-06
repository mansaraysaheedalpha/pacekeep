// Agreement rules shared by the app, the assistant and tests. Pure
// functions only (no database), so every rule is tested in one place.

import { LEAD_STAGES, formatMoney } from "@/lib/crm/constants";
import { proposalLabel, proposalTotals } from "@/lib/proposals/logic";

// ── Statuses ─────────────────────────────────────────────────────────

export const AGREEMENT_STATUSES = ["draft", "sent", "signed", "cancelled"] as const;
export type AgreementStatus = (typeof AGREEMENT_STATUSES)[number];

export const AGREEMENT_STATUS_LABEL: Record<AgreementStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  signed: "Signed",
  cancelled: "Cancelled",
};

export const AGREEMENT_STATUS_STYLE: Record<AgreementStatus, string> = {
  draft: "bg-gray-100 text-gray-700",
  sent: "bg-sky-50 text-sky-700",
  signed: "bg-emerald-50 text-emerald-800",
  cancelled: "bg-red-50 text-red-700",
};

const TRANSITIONS: Record<AgreementStatus, AgreementStatus[]> = {
  // A draft can be signed directly (e.g. signed in the meeting).
  draft: ["sent", "signed", "cancelled"],
  sent: ["signed", "cancelled"],
  signed: [],
  cancelled: [],
};

export function canTransitionAgreement(from: string, to: string): boolean {
  return (TRANSITIONS[from as AgreementStatus] ?? []).includes(to as AgreementStatus);
}

export function isAgreementEditable(status: string): boolean {
  return status === "draft";
}

export const TEMPLATE_STATUSES = ["draft", "published", "archived"] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];

export function agreementLabel(number: number): string {
  return `A-${String(number).padStart(4, "0")}`;
}

/** Agreements are made from accepted proposals only. */
export function canCreateFromProposal(proposalStatus: string): string | null {
  return proposalStatus === "accepted" ? null : "Only an accepted proposal can become an agreement. Mark the proposal accepted first.";
}

/** Stage a lead could move to when an agreement is signed (offered, never forced). */
export function wonOffer(stage: string): boolean {
  return stage !== "won" && stage !== "lost" && (LEAD_STAGES as readonly string[]).includes(stage);
}

// ── Clauses ──────────────────────────────────────────────────────────

export type Clause = { id: string; heading: string; body: string; locked: boolean };

export const CLAUSE_LIMITS = { count: 60, heading: 200, body: 8000 } as const;

/** Check and normalise a clause list (from a form, the DB or the assistant). */
export function parseClauses(raw: unknown): { ok: true; clauses: Clause[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: "Clauses must be a list." };
  if (raw.length > CLAUSE_LIMITS.count) return { ok: false, error: `A template can have up to ${CLAUSE_LIMITS.count} clauses.` };
  const out: Clause[] = [];
  const ids = new Set<string>();
  for (const [n, c] of raw.entries()) {
    if (!c || typeof c !== "object") return { ok: false, error: `Clause ${n + 1} is not valid.` };
    const o = c as Record<string, unknown>;
    const heading = typeof o.heading === "string" ? o.heading.trim() : "";
    const body = typeof o.body === "string" ? o.body.replace(/\r\n/g, "\n").trim() : "";
    let id = typeof o.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(o.id) ? o.id : `c${n + 1}`;
    while (ids.has(id)) id = `${id}x`;
    ids.add(id);
    if (heading.length > CLAUSE_LIMITS.heading) return { ok: false, error: `Clause ${n + 1}: the heading is too long.` };
    if (body.length > CLAUSE_LIMITS.body) return { ok: false, error: `Clause ${n + 1}: the text can be up to ${CLAUSE_LIMITS.body.toLocaleString("en-US")} characters.` };
    out.push({ id, heading, body, locked: o.locked === true });
  }
  return { ok: true, clauses: out };
}

/** Why a template version can't be published yet, or null. */
export function publishBlocker(clauses: Clause[]): string | null {
  if (clauses.length === 0) return "Add at least one clause.";
  const n = clauses.findIndex((c) => !c.heading || !c.body);
  if (n >= 0) return `Clause ${n + 1} needs a heading and text.`;
  const bad = clauses.flatMap((c) => fieldsIn(`${c.heading}\n${c.body}`)).filter((f) => !isValidFieldKey(f));
  if (bad.length) return `Fix these merge fields: ${[...new Set(bad)].join(", ")}.`;
  return null;
}

export type ClauseEdit = { id: string; heading?: string; body?: string };

/**
 * Apply edits to an agreement's clauses. Locked clauses can't be changed;
 * clauses can't be added or removed on an agreement (that's the template's job).
 */
export function applyClauseEdits(current: Clause[], edits: ClauseEdit[]): { ok: true; clauses: Clause[] } | { ok: false; error: string } {
  const next = current.map((c) => ({ ...c }));
  for (const e of edits) {
    const c = next.find((x) => x.id === e.id);
    if (!c) return { ok: false, error: "That clause isn't on this agreement." };
    const heading = e.heading?.trim();
    const body = e.body?.replace(/\r\n/g, "\n").trim();
    const changes = (heading !== undefined && heading !== c.heading) || (body !== undefined && body !== c.body);
    if (!changes) continue;
    if (c.locked) return { ok: false, error: `"${c.heading}" is locked by the template and can't be changed.` };
    if (heading !== undefined) {
      if (!heading || heading.length > CLAUSE_LIMITS.heading) return { ok: false, error: "Each clause needs a heading (up to 200 characters)." };
      c.heading = heading;
    }
    if (body !== undefined) {
      if (!body || body.length > CLAUSE_LIMITS.body) return { ok: false, error: `Clause text can't be empty or over ${CLAUSE_LIMITS.body.toLocaleString("en-US")} characters.` };
      c.body = body;
    }
  }
  return { ok: true, clauses: next };
}

// ── Merge fields ─────────────────────────────────────────────────────

export const MERGE_FIELDS: { key: string; label: string; auto: boolean }[] = [
  { key: "client.company", label: "Client business name", auto: true },
  { key: "client.contact", label: "Client contact person", auto: true },
  { key: "client.signatory", label: "Who signs for the client (defaults to the contact)", auto: true },
  { key: "client.email", label: "Client email", auto: true },
  { key: "client.phone", label: "Client phone", auto: true },
  { key: "client.address", label: "Client address (fill in on the agreement)", auto: false },
  { key: "company.name", label: "Your company name", auto: true },
  { key: "company.legal_name", label: "Your legal name (Settings → Quote branding)", auto: true },
  { key: "company.address", label: "Your address (one line)", auto: true },
  { key: "company.reg_no", label: "Your registration number", auto: true },
  { key: "company.email", label: "Your email", auto: true },
  { key: "company.phone", label: "Your phone", auto: true },
  { key: "company.signatory", label: "Who signs for you", auto: true },
  { key: "proposal.number", label: "Proposal label, e.g. P-0003", auto: true },
  { key: "proposal.currency", label: "Proposal currency", auto: true },
  { key: "proposal.total_one_off", label: "One-off total", auto: true },
  { key: "proposal.deposit", label: "50% of the one-off total", auto: true },
  { key: "proposal.balance", label: "One-off total minus the deposit", auto: true },
  { key: "proposal.monthly", label: "Monthly total", auto: true },
  { key: "proposal.items", label: "List of packages with prices", auto: true },
  { key: "agreement.number", label: "Agreement number, e.g. A-0001", auto: true },
  { key: "agreement.date", label: "Effective date", auto: true },
  { key: "agreement.start_date", label: "Start date", auto: true },
];

const FIELD_RE = /\{\{\s*([^{}]*?)\s*\}\}/g;
const KEY_RE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;

export function isValidFieldKey(key: string): boolean {
  return KEY_RE.test(key) && key.length <= 60;
}

/** Merge field keys used in a text, in order, without duplicates. */
export function fieldsIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(FIELD_RE)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

export type MergeValues = Record<string, string>;

const has = (values: MergeValues, k: string) => typeof values[k] === "string" && values[k].trim() !== "";

/** Replace known fields; unknown or empty ones stay as {{key}} so they're visible. */
export function resolveText(text: string, values: MergeValues): string {
  return text.replace(FIELD_RE, (whole, key: string) => (has(values, key) ? values[key] : whole));
}

/** Fields that still have no value, across all clauses. */
export function unresolvedFields(clauses: Pick<Clause, "heading" | "body">[], values: MergeValues): string[] {
  const out: string[] = [];
  for (const c of clauses) for (const f of fieldsIn(`${c.heading}\n${c.body}`)) if (!has(values, f) && !out.includes(f)) out.push(f);
  return out;
}

/** Why an agreement can't be sent or signed yet, or null. */
export function agreementSendBlocker(a: { clauses: Clause[]; values: MergeValues; effectiveDate: Date | string | null }): string | null {
  if (a.clauses.length === 0) return "This agreement has no clauses.";
  if (!a.effectiveDate) return "Set the effective date first.";
  const missing = unresolvedFields(a.clauses, a.values);
  if (missing.length) return `Fill in ${missing.length === 1 ? "this field" : "these fields"} first: ${missing.join(", ")}.`;
  return null;
}

export const fmtLongDate = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Values filled by hand: only valid keys, short strings, empty ones dropped. */
export function cleanManualValues(raw: Record<string, unknown>): { ok: true; values: MergeValues } | { ok: false; error: string } {
  const out: MergeValues = {};
  const entries = Object.entries(raw);
  if (entries.length > 60) return { ok: false, error: "Too many fields." };
  for (const [k, v] of entries) {
    if (!isValidFieldKey(k)) return { ok: false, error: `"${k}" isn't a valid field name.` };
    if (v !== null && typeof v !== "string") return { ok: false, error: `${k} must be text.` };
    if (typeof v === "string" && v.length > 2000) return { ok: false, error: `${k} is too long.` };
    out[k] = typeof v === "string" ? v.trim() : "";
  }
  return { ok: true, values: out };
}

export type MergeSource = {
  number: number;
  effectiveDate: Date | null;
  startDate: Date | null;
  lead: { company: string; contactName: string | null; email: string | null; phone: string | null };
  proposal: {
    number: number;
    version: number;
    currency: string;
    items: { name: string; billing: string; quantity: number; unitPrice: number }[];
  } | null;
  workspaceName: string;
  branding: { legalName: string | null; address: string | null; regNo: string | null; email: string | null; phone: string | null; signatory: string | null } | null;
};

/** Values for the date and number fields (recomputed when dates change). */
export function agreementValues(number: number, effectiveDate: Date | null, startDate: Date | null): MergeValues {
  return {
    "agreement.number": agreementLabel(number),
    "agreement.date": effectiveDate ? fmtLongDate(effectiveDate) : "",
    "agreement.start_date": startDate ? fmtLongDate(startDate) : "",
  };
}

/** All values that can be worked out from the lead, proposal and branding. */
export function buildMergeValues(s: MergeSource): MergeValues {
  const b = s.branding;
  const v: MergeValues = {
    "client.company": s.lead.company,
    "client.contact": s.lead.contactName ?? "",
    "client.signatory": s.lead.contactName ?? "",
    "client.email": s.lead.email ?? "",
    "client.phone": s.lead.phone ?? "",
    "company.name": s.workspaceName,
    "company.legal_name": b?.legalName || s.workspaceName,
    "company.address": (b?.address ?? "").split("\n").map((l) => l.trim()).filter(Boolean).join(", "),
    "company.reg_no": b?.regNo ?? "",
    "company.email": b?.email ?? "",
    "company.phone": b?.phone ?? "",
    "company.signatory": b?.signatory ?? "",
    ...agreementValues(s.number, s.effectiveDate, s.startDate),
  };
  if (s.proposal) {
    const p = s.proposal;
    const t = proposalTotals(p.items);
    const deposit = Math.round(t.oneOff / 2);
    v["proposal.number"] = proposalLabel(p.number, p.version);
    v["proposal.currency"] = p.currency;
    v["proposal.total_one_off"] = formatMoney(t.oneOff);
    v["proposal.deposit"] = formatMoney(deposit);
    v["proposal.balance"] = formatMoney(t.oneOff - deposit);
    v["proposal.monthly"] = formatMoney(t.monthly);
    v["proposal.items"] = p.items
      .map((i) => {
        const per = i.billing === "monthly" ? " per month" : "";
        const qty = i.quantity > 1 ? ` x ${i.quantity}` : "";
        return `- ${i.name}${qty}: ${p.currency} ${formatMoney(i.unitPrice * i.quantity)}${per}`;
      })
      .join("\n");
  }
  return v;
}

// ── Signed copy upload ───────────────────────────────────────────────

export const SIGNED_COPY_MAX_BYTES = 10 * 1024 * 1024;
export const SIGNED_COPY_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
/** Chunk size for uploads (under the hosting platform's request limit). */
export const UPLOAD_CHUNK_BYTES = 3 * 1024 * 1024;

export function uploadError(f: { type: string; size: number }): string | null {
  if (!(SIGNED_COPY_TYPES as readonly string[]).includes(f.type)) return "Upload a PDF or a photo (JPEG or PNG).";
  if (!Number.isInteger(f.size) || f.size <= 0) return "That file is empty.";
  if (f.size > SIGNED_COPY_MAX_BYTES) return "The file is over 10 MB. Take a photo instead, or compress the PDF.";
  return null;
}

/** Check the first bytes really match the claimed type. */
export function sniffMatches(type: string, head: Uint8Array): boolean {
  const starts = (...b: number[]) => b.every((x, i) => head[i] === x);
  if (type === "application/pdf") return starts(0x25, 0x50, 0x44, 0x46); // %PDF
  if (type === "image/jpeg") return starts(0xff, 0xd8, 0xff);
  if (type === "image/png") return starts(0x89, 0x50, 0x4e, 0x47);
  return false;
}

/** Fit an image's long edge into `max` pixels, keeping its shape. */
export function fitSize(w: number, h: number, max = 2000): { w: number; h: number } {
  const long = Math.max(w, h);
  if (long <= max) return { w, h };
  const k = max / long;
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

/** Rules for marking signed: a copy, or an explicit "no copy" with a note. */
export function signedBlocker(opts: { hasCopy: boolean; noCopy: boolean; note: string | null | undefined }): string | null {
  if (opts.hasCopy) return null;
  if (!opts.noCopy) return "Upload the signed copy, or confirm it was signed on paper with no copy.";
  if (!opts.note || opts.note.trim().length < 3) return "Add a short note on where the signed paper copy is.";
  return null;
}

// ── Permissions ──────────────────────────────────────────────────────

export type Actor = { userId: string; role: string };

/** Admins, the agreement's creator, or the lead's owner. */
export function canManageAgreement(actor: Actor, a: { createdBy: string | null }, lead: { ownerId: string | null }): boolean {
  return actor.role === "admin" || a.createdBy === actor.userId || lead.ownerId === actor.userId;
}
