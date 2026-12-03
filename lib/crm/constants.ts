// Shared (client + server) CRM constants. No Prisma import so client
// components can use these.

export const LEAD_STAGES = [
  "prospect",
  "contacted",
  "meeting",
  "proposal",
  "negotiation",
  "won",
  "lost",
] as const;
export type LeadStageValue = (typeof LEAD_STAGES)[number];

export const OPEN_STAGES: readonly LeadStageValue[] = [
  "prospect",
  "contacted",
  "meeting",
  "proposal",
  "negotiation",
];

export const STAGE_LABEL: Record<LeadStageValue, string> = {
  prospect: "Prospect",
  contacted: "Contacted",
  meeting: "Meeting",
  proposal: "Proposal sent",
  negotiation: "Negotiation",
  won: "Won",
  lost: "Lost",
};

export const STAGE_STYLE: Record<LeadStageValue, string> = {
  prospect: "bg-gray-100 text-gray-700",
  contacted: "bg-sky-50 text-sky-700",
  meeting: "bg-indigo-50 text-indigo-700",
  proposal: "bg-violet-50 text-violet-700",
  negotiation: "bg-amber-50 text-amber-800",
  won: "bg-emerald-50 text-emerald-800",
  lost: "bg-red-50 text-red-700",
};

// Activity kinds a person can log by hand (the rest are system-made).
export const LOGGABLE_ACTIVITY = [
  "note",
  "call",
  "whatsapp",
  "email",
  "meeting",
] as const;
export type LoggableActivityValue = (typeof LOGGABLE_ACTIVITY)[number];

export const ACTIVITY_LABEL: Record<string, string> = {
  created: "Lead created",
  note: "Note",
  call: "Call",
  whatsapp: "WhatsApp",
  email: "Email",
  meeting: "Meeting",
  stage_changed: "Stage changed",
  owner_changed: "Owner changed",
  quote_created: "Quote created",
  quote_status_changed: "Quote updated",
  project_started: "Delivery project started",
  imported: "Imported from spreadsheet",
};

export const INDUSTRY_SUGGESTIONS = [
  "Hospitality",
  "Retail",
  "Healthcare",
  "Education",
  "Professional services",
  "Construction",
  "Other",
];

export function formatMoney(v: number | null): string {
  if (v === null) return "—";
  return v.toLocaleString("en-US");
}

// wa.me needs digits only, with country code.
export function whatsappChatUrl(phone: string): string | null {
  const digits = phone.replace(/[^\d]/g, "");
  return digits.length >= 7 ? `https://wa.me/${digits}` : null;
}

// Days without any activity before an open lead counts as "going cold".
export const STALE_AFTER_DAYS = 7;

export function isStale(updatedAt: Date | string, now: Date = new Date()): boolean {
  return now.getTime() - new Date(updatedAt).getTime() > STALE_AFTER_DAYS * 24 * 60 * 60 * 1000;
}
