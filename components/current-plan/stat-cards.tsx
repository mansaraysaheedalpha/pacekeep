import type { LocalTarget } from "@/lib/local/types";

const CARDS = [
  { key: "todo", label: "Todo", labelClass: "text-gray-600" },
  { key: "in_progress", label: "In progress", labelClass: "text-sky-700" },
  { key: "blocked", label: "Blocked", labelClass: "text-amber-700" },
  { key: "done", label: "Done", labelClass: "text-emerald-700" },
] as const;

// Accepts LocalTarget (the local-store row shape). Only reads .status,
// which is identical in both LocalTarget and ClientTarget.
export function StatCards({ targets }: { targets: LocalTarget[] }) {
  const counts = { todo: 0, in_progress: 0, blocked: 0, done: 0 };
  for (const t of targets) counts[t.status]++;

  return (
    <div className="grid grid-cols-4 gap-2">
      {CARDS.map((c) => (
        <div
          key={c.key}
          className="rounded-xl border border-gray-200 bg-white px-3 py-3"
        >
          <p className="text-2xl font-semibold leading-none text-gray-900">
            {counts[c.key]}
          </p>
          <p className={`mt-1.5 text-xs font-medium ${c.labelClass}`}>
            {c.label}
          </p>
        </div>
      ))}
    </div>
  );
}
