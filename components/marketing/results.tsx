import type { summarizeFunnel } from "@/lib/marketing/logic";

type Totals = ReturnType<typeof summarizeFunnel>;

export function cashText(cash: Totals["cash"]) {
  return cash.length ? cash.map(({ currency, total }) => `${currency} ${total.toLocaleString()}`).join(" · ") : "—";
}

export function CampaignMetrics({ totals, showEnquiries = false, visits }: { totals: Totals; showEnquiries?: boolean; visits?: number }) {
  const metrics = [
    ...(visits === undefined ? [] : [["Visits", visits.toLocaleString()]]),
    ...(showEnquiries ? [["Enquiries", totals.enquiries], ["Bookings", totals.bookings]] : []),
    ["Leads credited", totals.leads],
    ["Qualified", totals.qualified],
    ["Won", totals.won],
    ["Cash collected", cashText(totals.cash)],
  ];
  return (
    <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
      {metrics.map(([label, value]) => (
        <div key={label} className="min-w-0 wrap-anywhere">
          <dt className="text-xs text-gray-500">{label}</dt>
          <dd className="font-semibold text-gray-900">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
