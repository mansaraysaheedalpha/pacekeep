"use client";

import { Check } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { STATUS_LABEL, STATUS_STYLES } from "@/components/ui/status-pill";
import { TARGET_STATUSES, type TargetStatusValue } from "@/lib/zod-schemas";

export function StatusPicker({
  open,
  current,
  onPick,
  onClose,
}: {
  open: boolean;
  current: TargetStatusValue;
  onPick: (s: TargetStatusValue) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Change status">
      <ul className="space-y-1">
        {TARGET_STATUSES.map((s) => (
          <li key={s}>
            <button
              type="button"
              onClick={() => onPick(s)}
              className="flex w-full items-center justify-between rounded-lg px-3 py-3 text-left hover:bg-gray-50"
            >
              <span className="flex items-center gap-3">
                <span
                  className={cn(
                    "inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-medium",
                    STATUS_STYLES[s],
                  )}
                >
                  {STATUS_LABEL[s]}
                </span>
              </span>
              {s === current && (
                <Check className="h-4 w-4 text-[#2E7D45]" aria-hidden />
              )}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
