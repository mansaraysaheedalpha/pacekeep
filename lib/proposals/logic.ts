// Proposal rules shared by the app, the assistant and tests. Pure
// functions only (no database), so every rule is tested in one place.

import { LEAD_STAGES, type LeadStageValue } from "@/lib/crm/constants";

export const PROPOSAL_STATUSES = ["draft", "sent", "accepted", "declined", "expired"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export const PROPOSAL_STATUS_LABEL: Record<ProposalStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
  expired: "Expired",
};

export const PROPOSAL_STATUS_STYLE: Record<ProposalStatus, string> = {
  draft: "bg-gray-100 text-gray-700",
  sent: "bg-sky-50 text-sky-700",
  accepted: "bg-emerald-50 text-emerald-800",
  declined: "bg-red-50 text-red-700",
  expired: "bg-amber-50 text-amber-800",
};

export const PROPOSAL_SECTIONS = [
  { key: "situation", label: "Your situation", hint: "The client's current situation and the problem to solve." },
  { key: "solution", label: "Proposed solution", hint: "What we'll do and how it solves the problem." },
  { key: "included", label: "Included", hint: "What's in scope." },
  { key: "not_included", label: "Not included", hint: "What's out of scope, to avoid surprises." },
  { key: "timeline", label: "Timeline", hint: "Key steps and dates." },
  { key: "client_responsibilities", label: "What we need from you", hint: "Inputs, approvals and access the client provides." },
  { key: "payment_terms", label: "Payment terms", hint: "Deposit, balance and payment methods." },
  { key: "care_plan", label: "Care plan", hint: "Ongoing support and its terms." },
  { key: "next_steps", label: "Next steps", hint: "How to accept and what happens next." },
] as const;
export type SectionKey = (typeof PROPOSAL_SECTIONS)[number]["key"];
export type Sections = Partial<Record<SectionKey, string>>;
export const SECTION_KEYS = PROPOSAL_SECTIONS.map((s) => s.key) as SectionKey[];

export const BILLING = ["one_off", "monthly"] as const;
export type Billing = (typeof BILLING)[number];

export type PackageLike = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  unit: string | null;
  currency: string;
  billing: string;
  priceIsFrom: boolean;
  offerGroup: string | null;
  regularPrice: number | null;
  regularAfterMonths: number | null;
};

export type ItemLike = {
  billing: string;
  quantity: number;
  unitPrice: number;
  listPrice: number;
  rate: number;
  priceIsFrom: boolean;
  approval: string;
};

/** Package price converted into the proposal's currency. */
export function convertedListPrice(listPrice: number, rate: number): number {
  return Math.round(listPrice * rate);
}

/**
 * A line item copied from a package. The price is frozen on the item, so
 * later changes to the package never alter an existing proposal.
 */
export function copyPackageToItem(pkg: PackageLike, proposalCurrency: string, rate: number | null) {
  const same = pkg.currency === proposalCurrency;
  if (!same && (!rate || !(rate > 0))) {
    throw new Error(`Set the exchange rate (1 ${pkg.currency} = ? ${proposalCurrency}) before adding this package.`);
  }
  const r = same ? 1 : (rate as number);
  return {
    packageId: pkg.id,
    name: pkg.name,
    description: pkg.description,
    billing: pkg.billing === "monthly" ? "monthly" : "one_off",
    unit: pkg.unit,
    quantity: 1,
    listPrice: pkg.price,
    packageCurrency: pkg.currency,
    rate: r,
    priceIsFrom: pkg.priceIsFrom,
    offerGroup: pkg.offerGroup,
    regularPrice: pkg.regularPrice,
    regularAfterMonths: pkg.regularAfterMonths,
    unitPrice: convertedListPrice(pkg.price, r),
    adjustReason: null as string | null,
    approval: "none" as const,
  };
}

export type PriceCheck =
  | { ok: true; approval: "none" | "pending"; reasonRequired: boolean }
  | { ok: false; error: string };

/**
 * Rules for changing a line's price:
 * - the package price (converted) needs no reason;
 * - above it is allowed only for "from" prices, with a reason;
 * - below it is a discount: needs a reason and an admin's approval.
 */
export function checkPrice(item: Pick<ItemLike, "listPrice" | "rate" | "priceIsFrom">, newPrice: number, reason: string | null): PriceCheck {
  if (!Number.isInteger(newPrice) || newPrice < 0) return { ok: false, error: "Enter a whole number, 0 or more." };
  const floor = convertedListPrice(item.listPrice, item.rate);
  if (newPrice === floor) return { ok: true, approval: "none", reasonRequired: false };
  const hasReason = Boolean(reason && reason.trim().length >= 3);
  if (newPrice > floor) {
    if (!item.priceIsFrom) return { ok: false, error: "This package has a fixed price. Only \"from\" prices can be raised." };
    if (!hasReason) return { ok: false, error: "Say why the price is adjusted." };
    return { ok: true, approval: "none", reasonRequired: true };
  }
  if (!hasReason) return { ok: false, error: "Say why the price is lower. An admin will need to approve it." };
  return { ok: true, approval: "pending", reasonRequired: true };
}

/** One-off and monthly totals, kept separate. */
export function proposalTotals(items: Pick<ItemLike, "billing" | "quantity" | "unitPrice">[]) {
  let oneOff = 0;
  let monthly = 0;
  for (const i of items) {
    const line = i.unitPrice * i.quantity;
    if (i.billing === "monthly") monthly += line;
    else oneOff += line;
  }
  return { oneOff, monthly };
}

export function isEditable(status: string): boolean {
  return status === "draft";
}

const TRANSITIONS: Record<ProposalStatus, ProposalStatus[]> = {
  draft: ["sent"],
  sent: ["accepted", "declined", "expired"],
  accepted: [],
  declined: [],
  expired: [],
};

export function canTransition(from: string, to: string): boolean {
  return (TRANSITIONS[from as ProposalStatus] ?? []).includes(to as ProposalStatus);
}

/** Why a draft can't be marked sent yet, or null if it can. */
export function sendBlocker(items: Pick<ItemLike, "approval">[]): string | null {
  if (items.length === 0) return "Add at least one package first.";
  if (items.some((i) => i.approval === "pending")) return "A price change is waiting for an admin's approval.";
  if (items.some((i) => i.approval === "rejected")) return "An admin rejected a price change. Fix that line first.";
  return null;
}

const stageIndex = (s: string) => LEAD_STAGES.indexOf(s as LeadStageValue);

/** Stage a lead should move to when a proposal changes status (null = no change). */
export function stageAfter(event: "sent" | "accepted", current: string): LeadStageValue | null {
  if (current === "won" || current === "lost") return null;
  const target: LeadStageValue = event === "sent" ? "proposal" : "negotiation";
  return stageIndex(current) < stageIndex(target) ? target : null;
}

export function nextVersion(existing: number[]): number {
  return (existing.length ? Math.max(...existing) : 0) + 1;
}

/**
 * Limited-offer slots (e.g. founding rates). A group's limit is the largest
 * limit set on any package in it; each accepted proposal that includes the
 * group uses one slot.
 */
export function offerUsage(
  packages: { offerGroup: string | null; offerLimit: number | null }[],
  acceptedItems: { proposalId: string; offerGroup: string | null }[],
  excludeProposalId?: string,
) {
  const limits = new Map<string, number>();
  for (const p of packages) {
    if (!p.offerGroup || p.offerLimit == null) continue;
    limits.set(p.offerGroup, Math.max(limits.get(p.offerGroup) ?? 0, p.offerLimit));
  }
  const used = new Map<string, Set<string>>();
  for (const i of acceptedItems) {
    if (!i.offerGroup || i.proposalId === excludeProposalId) continue;
    const set = used.get(i.offerGroup) ?? new Set<string>();
    set.add(i.proposalId);
    used.set(i.offerGroup, set);
  }
  return [...limits.entries()].map(([group, limit]) => {
    const n = used.get(group)?.size ?? 0;
    return { group, limit, used: n, left: Math.max(0, limit - n) };
  });
}

export type Actor = { userId: string; role: string };

/** Who can edit or change a proposal: admins, its creator, or the lead's owner. */
export function canManageProposal(actor: Actor, p: { createdBy: string | null }, lead: { ownerId: string | null }): boolean {
  return actor.role === "admin" || p.createdBy === actor.userId || lead.ownerId === actor.userId;
}

/**
 * Who can approve a discount: an admin who didn't create the proposal.
 * If they're the only admin, they may approve their own.
 */
export function canApproveDiscount(actor: Actor, p: { createdBy: string | null }, adminCount: number): boolean {
  if (actor.role !== "admin") return false;
  return p.createdBy !== actor.userId || adminCount <= 1;
}

export function proposalLabel(number: number, version: number): string {
  return `P-${String(number).padStart(4, "0")}${version > 1 ? ` v${version}` : ""}`;
}

/**
 * Whether a client share link can be opened. Only sent or accepted
 * proposals are shared; a sent one stops at the end of its valid-until day.
 */
export function shareState(
  p: { status: string; shareEnabled: boolean; shareToken: string | null; validUntil: Date | null },
  now: Date = new Date(),
): "ok" | "off" | "expired" | "unavailable" {
  if (!p.shareToken || !p.shareEnabled) return "off";
  if (p.status !== "sent" && p.status !== "accepted") return "unavailable";
  if (p.status === "sent" && p.validUntil) {
    const end = new Date(p.validUntil);
    end.setUTCHours(23, 59, 59, 999);
    if (now > end) return "expired";
  }
  return "ok";
}

/** Plain-language note for a founding / limited-offer line. */
export function offerNote(i: { offerGroup: string | null; regularPrice: number | null; regularAfterMonths: number | null; billing: string; rate: number }, currency: string): string | null {
  if (!i.offerGroup) return null;
  const parts = [`${i.offerGroup} rate`];
  if (i.regularPrice != null) {
    const per = i.billing === "monthly" ? "/month" : "";
    const after = i.regularAfterMonths ? ` after ${i.regularAfterMonths} month${i.regularAfterMonths === 1 ? "" : "s"}` : " afterwards";
    parts.push(`${currency} ${convertedListPrice(i.regularPrice, i.rate).toLocaleString("en-US")}${per}${after}`);
  }
  return parts.join("; ");
}
