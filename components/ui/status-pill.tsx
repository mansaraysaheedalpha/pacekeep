import { cn } from "@/lib/utils";
import type { TargetStatusValue } from "@/lib/zod-schemas";

const STATUS_LABEL: Record<TargetStatusValue, string> = {
  todo: "Todo",
  in_progress: "In progress",
  done: "Done",
  blocked: "Blocked",
};

const STATUS_STYLES: Record<TargetStatusValue, string> = {
  todo: "bg-gray-100 text-gray-700 border-gray-200",
  in_progress: "bg-amber-50 text-amber-800 border-amber-200",
  done: "bg-emerald-50 text-emerald-800 border-emerald-200",
  blocked: "bg-rose-50 text-rose-800 border-rose-200",
};

export function statusLabel(status: TargetStatusValue): string {
  return STATUS_LABEL[status];
}

export function StatusPill({
  status,
  size = "sm",
  className,
}: {
  status: TargetStatusValue;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border font-medium",
        size === "md" ? "px-2.5 py-1 text-sm" : "px-2 py-0.5 text-xs",
        STATUS_STYLES[status],
        className,
      )}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

export { STATUS_LABEL, STATUS_STYLES };
