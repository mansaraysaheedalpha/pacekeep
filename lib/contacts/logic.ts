// Pure rules for the people at a lead's business. No DB access here, so
// these are unit-tested directly.

export const INFLUENCE = ["decides", "influences", "uses"] as const;
export type Influence = (typeof INFLUENCE)[number];
export const INFLUENCE_LABEL: Record<Influence, string> = {
  decides: "Decides",
  influences: "Influences",
  uses: "Uses it",
};

export type ContactInput = {
  name?: string | null;
  role?: string | null;
  phone?: string | null;
  email?: string | null;
  isDecisionMaker?: boolean | null;
  influence?: string | null;
  notes?: string | null;
};

export type CleanContact = {
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
  isDecisionMaker: boolean;
  influence: Influence | null;
  notes: string | null;
};

const blank = (v: string | null | undefined, max: number) => {
  const t = (v ?? "").trim().slice(0, max);
  return t ? t : null;
};

export function cleanContact(input: ContactInput): { ok: true; value: CleanContact } | { ok: false; error: string } {
  const name = blank(input.name, 200);
  if (!name) return { ok: false, error: "Add the person's name." };
  const email = blank(input.email, 200);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "That email doesn't look right." };
  const phone = blank(input.phone, 50);
  if (phone && !/\d/.test(phone)) return { ok: false, error: "That phone number doesn't look right." };
  const inf = blank(input.influence, 20);
  if (inf && !(INFLUENCE as readonly string[]).includes(inf)) return { ok: false, error: "Pick decides, influences or uses." };
  const influence = (inf as Influence | null) ?? null;
  return {
    ok: true,
    value: {
      name,
      role: blank(input.role, 120),
      phone,
      email,
      // Someone who "decides" is a decision-maker by definition.
      isDecisionMaker: Boolean(input.isDecisionMaker) || influence === "decides",
      influence,
      notes: blank(input.notes, 2000),
    },
  };
}

/** The Lead fields that mirror the primary contact. */
export function primaryLeadFields(c: { name: string; phone: string | null; email: string | null }) {
  return { contactName: c.name, phone: c.phone, email: c.email };
}

type LeadContactFields = { contactName: string | null; phone: string | null; email: string | null };
type ContactRow = { id: string; name: string; phone: string | null; email: string | null; isPrimary: boolean };

/**
 * The Lead's own contact fields are the source of truth for the primary
 * contact (they're edited by the lead form, imports and the assistant).
 * Returns what to do so the People list matches them:
 *  - create a primary row (lead has contact details but no primary yet)
 *  - update the primary row (the lead's fields changed elsewhere)
 *  - nothing
 */
export function reconcilePrimary(
  lead: LeadContactFields,
  contacts: ContactRow[],
): { op: "create"; data: { name: string; phone: string | null; email: string | null } } | { op: "update"; id: string; data: { name: string; phone: string | null; email: string | null } } | null {
  const name = blank(lead.contactName, 200);
  const phone = blank(lead.phone, 50);
  const email = blank(lead.email, 200);
  const primary = contacts.find((c) => c.isPrimary);
  if (!primary) {
    if (!name && !phone && !email) return null;
    return { op: "create", data: { name: name ?? phone ?? email ?? "Contact", phone, email } };
  }
  const data = { name: name ?? primary.name, phone, email };
  if (data.name === primary.name && data.phone === primary.phone && data.email === primary.email) return null;
  return { op: "update", id: primary.id, data };
}

/** After removing the primary contact, who takes over (oldest first), if anyone. */
export function nextPrimary<T extends { id: string; createdAt: Date | string }>(rest: T[]): T | null {
  if (!rest.length) return null;
  return [...rest].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())[0];
}

/** Decision-makers first, then primary, then by name. */
export function sortContacts<T extends { name: string; isPrimary: boolean; isDecisionMaker: boolean }>(xs: T[]): T[] {
  return [...xs].sort(
    (a, b) => Number(b.isPrimary) - Number(a.isPrimary) || Number(b.isDecisionMaker) - Number(a.isDecisionMaker) || a.name.localeCompare(b.name),
  );
}
