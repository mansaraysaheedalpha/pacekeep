import { z } from "zod";

// Pure parsing/decision rules for Cal.com booking webhooks
// (POST /api/inbound/cal-booking). No database imports: unit-tested directly.

export const INBOUND_SOURCE_CAL = "cal";
export const LEAD_SOURCE_CONSULTATION = "Website consultation";
export const CAL_NEXT_ACTION = "Strategy consultation (Cal.com)";

export type CalEvent = "created" | "rescheduled" | "cancelled";

const TRIGGERS: Record<string, CalEvent> = {
  BOOKING_CREATED: "created",
  BOOKING_RESCHEDULED: "rescheduled",
  BOOKING_CANCELLED: "cancelled",
};

const s = z.unknown().optional();
const envelopeSchema = z.object({
  triggerEvent: z.string().optional(),
  createdAt: s,
  payload: z
    .object({
      uid: s,
      title: s,
      startTime: s,
      endTime: s,
      attendees: z.array(z.unknown()).optional().nullable(),
      responses: z.record(z.string(), z.unknown()).optional().nullable(),
      additionalNotes: s,
      description: s,
      location: s,
      rescheduleUid: s,
      fromReschedule: s,
      originalRescheduledBooking: s,
      cancellationReason: s,
      metadata: s,
    })
    .passthrough()
    .optional()
    .nullable(),
});

export type ParsedCalBooking = {
  event: CalEvent;
  uid: string;
  title: string | null;
  startTime: Date | null;
  endTime: Date | null;
  name: string | null;
  email: string | null;
  timeZone: string | null;
  company: string | null;
  notes: string | null;
  location: string | null;
  previousUid: string | null;
  cancellationReason: string | null;
  attribution: CalAttribution;
};

// Campaign attribution sent by the website as booking-link
// `metadata[key]=value` params; Cal.com returns them as payload.metadata.
export type CalAttribution = {
  pkCode?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  landingUrl?: string;
};

export const PK_CODE_PATTERN = /^[A-Za-z0-9_-]+$/;
const UTM_KEYS = ["utmSource", "utmMedium", "utmCampaign", "utmContent", "utmTerm"] as const;

// Each key is validated on its own; a bad value is dropped, never fatal.
export function parseCalAttribution(meta: unknown): CalAttribution {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return {};
  const m = meta as Record<string, unknown>;
  const val = (v: unknown, max: number) => {
    if (typeof v !== "string") return null;
    const t = v.trim();
    return t && t.length <= max ? t : null;
  };
  const out: CalAttribution = {};
  const code = val(m.pkCode, 64);
  if (code && PK_CODE_PATTERN.test(code)) out.pkCode = code;
  for (const k of UTM_KEYS) {
    const v = val(m[k], 160);
    if (v) out[k] = v;
  }
  const landing = val(m.landingUrl, 2000);
  if (landing && landing.startsWith("/") && !landing.startsWith("//") && !landing.startsWith("/\\") && !/\s/.test(landing)) {
    out.landingUrl = landing;
  }
  return out;
}

export type CalParseResult =
  | { ok: true; data: ParsedCalBooking }
  | { ok: true; ignored: true }
  | { ok: false; error: string };

function str(v: unknown, max = 2000): string | null {
  if (typeof v === "number") v = String(v);
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, max);
  return t ? t : null;
}

function date(v: unknown): Date | null {
  const t = str(v);
  if (!t) return null;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Cal.com responses are either plain values or { label, value } objects.
export function responseValue(v: unknown): string | null {
  if (v && typeof v === "object" && !Array.isArray(v) && "value" in v) v = (v as { value: unknown }).value;
  if (Array.isArray(v)) return str(v.filter((x) => typeof x === "string").join(", "));
  return str(v);
}

const COMPANY_KEY = /company|business|organi[sz]ation/i;

export function parseCalBooking(body: unknown): CalParseResult {
  const r = envelopeSchema.safeParse(body);
  if (!r.success) return { ok: false, error: "Invalid body" };
  const event = TRIGGERS[(r.data.triggerEvent ?? "").toUpperCase()];
  if (!event) return { ok: true, ignored: true };
  const p = r.data.payload;
  if (!p) return { ok: false, error: "Missing payload" };
  const uid = str(p.uid, 200);
  if (!uid) return { ok: false, error: "Missing payload.uid" };

  const att = (p.attendees?.[0] ?? {}) as Record<string, unknown>;
  const resp = (p.responses ?? {}) as Record<string, unknown>;
  let company: string | null = null;
  for (const [k, v] of Object.entries(resp)) {
    if (COMPANY_KEY.test(k)) {
      company = responseValue(v);
      if (company) break;
    }
  }
  const respName = resp.name;
  // "name" may be a { firstName, lastName } object in newer Cal versions.
  let name = responseValue(respName);
  const nv = respName && typeof respName === "object" && "value" in respName ? (respName as { value: unknown }).value : respName;
  if (!name && nv && typeof nv === "object") {
    const o = nv as Record<string, unknown>;
    name = str([str(o.firstName), str(o.lastName)].filter(Boolean).join(" "));
  }
  name = collapse(str(att.name, 200) ?? name);
  const email = (str(att.email, 320) ?? responseValue(resp.email))?.toLowerCase() ?? null;
  const notes = responseValue(resp.notes) ?? str(p.additionalNotes, 5000) ?? str(p.description, 5000);
  const orig = p.originalRescheduledBooking as Record<string, unknown> | null | undefined;
  const previousUid =
    str(p.rescheduleUid, 200) ?? str(p.fromReschedule, 200) ?? (orig && typeof orig === "object" ? str(orig.uid, 200) : null);
  const loc = str(p.location, 500);

  return {
    ok: true,
    data: {
      event,
      uid,
      title: str(p.title, 300),
      startTime: date(p.startTime),
      endTime: date(p.endTime),
      name,
      email,
      timeZone: str(att.timeZone, 100),
      company: collapse(company),
      notes,
      location: loc && !loc.startsWith("integrations:") ? loc : loc ? loc.replace("integrations:", "").replace(/_/g, " ") : null,
      previousUid: previousUid && previousUid !== uid ? previousUid : null,
      cancellationReason: str(p.cancellationReason, 2000),
      attribution: parseCalAttribution(p.metadata),
    },
  };
}

function collapse(v: string | null): string | null {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t ? t : null;
}

export function calExternalId(b: { uid: string; event: CalEvent }): string {
  return `${b.uid}:${b.event}`;
}

export function leadCompany(b: ParsedCalBooking): string {
  return b.company ?? b.name ?? b.email ?? "Unknown (Cal.com booking)";
}

// "Tue 9 Dec 2026, 14:00 UTC (15:00 Europe/London)"
export function formatMeetingTime(d: Date | null, tz: string | null): string {
  if (!d) return "an unknown time";
  const utc = new Intl.DateTimeFormat("en-GB", {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC",
  }).format(d).replace(/ at /, ", ");
  let local = "";
  if (tz && tz !== "UTC" && tz !== "Etc/UTC") {
    try {
      const t = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).format(d);
      local = ` (${t} ${tz})`;
    } catch {
      local = "";
    }
  }
  return `${utc} UTC${local}`;
}

export function bookingActivityBody(b: ParsedCalBooking): string {
  const when = formatMeetingTime(b.startTime, b.timeZone);
  let first: string;
  if (b.event === "created") first = `Booked a strategy consultation for ${when}`;
  else if (b.event === "rescheduled") first = `Consultation moved to ${when}`;
  else first = "Consultation cancelled" + (b.startTime ? ` (was ${when})` : "");
  const lines = [first];
  if (b.name || b.email) lines.push(`By ${[b.name, b.email ? `<${b.email}>` : null].filter(Boolean).join(" ")}`);
  if (b.company && b.event === "created") lines.push(`Company: ${b.company}`);
  if (b.location && b.event !== "cancelled") lines.push(`Location: ${b.location}`);
  if (b.event === "cancelled" && b.cancellationReason) lines.push(`Reason: ${b.cancellationReason}`);
  if (b.notes && b.event !== "cancelled") lines.push("", b.notes);
  return lines.join("\n");
}

export function bookingNotificationText(company: string, b: ParsedCalBooking): string {
  const when = formatMeetingTime(b.startTime, null);
  if (b.event === "created") return `${company} booked a consultation for ${when}`;
  if (b.event === "rescheduled") return `${company} moved their consultation to ${when}`;
  return `${company} cancelled their consultation`;
}

// Booking a meeting advances early-stage leads; later stages are left alone.
export function stageAfterBooking(stage: string): "meeting" | null {
  return stage === "prospect" || stage === "contacted" ? "meeting" : null;
}

// Date-only (YYYY-MM-DD, UTC) for nextFollowUpOn.
export function followUpDate(d: Date | null): Date | null {
  return d ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())) : null;
}
