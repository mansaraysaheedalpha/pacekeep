// Company facts: categories, hints and how often each kind goes stale.
// reviewDays null = doesn't go stale by default (can still be set per fact).

export const FACT_CATEGORIES = [
  { key: "about", label: "About us", hint: "Who you are, where you're based, years in business, notable clients.", reviewDays: null },
  { key: "offers", label: "What we sell", hint: "Each service or package: what it includes and the price range.", reviewDays: 90 },
  { key: "customers", label: "Audiences", hint: "Define a group, what they need, who decides, and where you can reach them.", reviewDays: 180 },
  { key: "why_us", label: "Positioning", hint: "Problems you solve and what sets you apart from competitors.", reviewDays: 180 },
  { key: "voice", label: "Brand voice", hint: "Tone, language, phrases to use or avoid in messages.", reviewDays: null },
  { key: "marketing_plan", label: "Marketing plan", hint: "Set an objective, period, audience, channels, and how you will measure progress.", reviewDays: 30 },
  { key: "goals", label: "Goals right now", hint: "Current targets and priorities, e.g. this month's launch plan.", reviewDays: 30 },
  { key: "rules", label: "Sales rules", hint: "Discount limits, approvals needed, things never to promise.", reviewDays: 90 },
  { key: "other", label: "Other", hint: "Anything else the team or the assistant should know.", reviewDays: null },
] as const;

export type FactCategory = (typeof FACT_CATEGORIES)[number]["key"];
export const FACT_CATEGORY_KEYS = FACT_CATEGORIES.map((c) => c.key) as [FactCategory, ...FactCategory[]];
export const STRATEGY_CATEGORIES: readonly FactCategory[] = ["marketing_plan", "customers"];

export function knowledgeEntryHref(id: string): string {
  return `/settings/company-facts#fact-${encodeURIComponent(id)}`;
}

export function categoryInfo(key: string) {
  return FACT_CATEGORIES.find((c) => c.key === key) ?? FACT_CATEGORIES[FACT_CATEGORIES.length - 1];
}

export function isFactStale(reviewBy: Date | string | null, now = new Date()): boolean {
  return reviewBy !== null && new Date(reviewBy).getTime() < now.getTime();
}
