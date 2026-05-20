import { cn } from "@/lib/utils";
import { initialsForName } from "@/lib/date";

const SIZES = {
  sm: "h-7 w-7 text-xs",
  md: "h-9 w-9 text-sm",
  lg: "h-12 w-12 text-base",
} as const;

// Stable color per name — picks one of a small palette based on a hash of the
// name string. Looks decent without storing a per-user color.
const TONES = [
  "bg-emerald-100 text-emerald-700",
  "bg-amber-100 text-amber-800",
  "bg-sky-100 text-sky-700",
  "bg-violet-100 text-violet-700",
  "bg-rose-100 text-rose-700",
  "bg-teal-100 text-teal-700",
];

function toneFor(name: string | null | undefined): string {
  const key = (name ?? "").toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return TONES[hash % TONES.length]!;
}

export function Avatar({
  name,
  size = "md",
  className,
  unassigned,
}: {
  name?: string | null;
  size?: keyof typeof SIZES;
  className?: string;
  unassigned?: boolean;
}) {
  if (unassigned || !name) {
    return (
      <div
        className={cn(
          "inline-flex items-center justify-center rounded-full border border-dashed border-gray-300 bg-gray-50 text-gray-400 font-medium",
          SIZES[size],
          className,
        )}
        aria-label="Unassigned"
      >
        ?
      </div>
    );
  }

  return (
    <div
      className={cn(
        "inline-flex items-center justify-center rounded-full font-medium",
        toneFor(name),
        SIZES[size],
        className,
      )}
      aria-label={name}
    >
      {initialsForName(name)}
    </div>
  );
}
