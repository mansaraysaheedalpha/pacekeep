import type { ClientTarget } from "./types";

export function StatusSummary({ targets }: { targets: ClientTarget[] }) {
  const counts = {
    todo: 0,
    in_progress: 0,
    done: 0,
    blocked: 0,
  };
  for (const t of targets) counts[t.status]++;

  return (
    <p className="text-sm text-gray-600">
      <span className="font-medium text-gray-800">{counts.todo}</span> Todo
      <span className="mx-1.5 text-gray-300">·</span>
      <span className="font-medium text-amber-700">{counts.in_progress}</span> In progress
      <span className="mx-1.5 text-gray-300">·</span>
      <span className="font-medium text-rose-700">{counts.blocked}</span> Blocked
      <span className="mx-1.5 text-gray-300">·</span>
      <span className="font-medium text-emerald-700">{counts.done}</span> Done
    </p>
  );
}
