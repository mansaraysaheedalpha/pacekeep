"use client";

import { Check } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Sheet } from "@/components/ui/sheet";
import type { ClientMember } from "@/components/current-plan/types";

export function OwnerPicker({
  open,
  current,
  members,
  onPick,
  onClose,
}: {
  open: boolean;
  current: string | null;
  members: ClientMember[];
  onPick: (userId: string | null) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Assign owner">
      <ul className="space-y-1">
        <li>
          <button
            type="button"
            onClick={() => onPick(null)}
            className="flex w-full items-center justify-between rounded-lg px-3 py-3 text-left hover:bg-gray-50"
          >
            <span className="flex items-center gap-3">
              <Avatar unassigned size="md" />
              <span className="text-sm text-gray-700">Unassigned</span>
            </span>
            {current === null && <Check className="h-4 w-4 text-[#2E7D45]" />}
          </button>
        </li>
        {members.map((m) => (
          <li key={m.userId}>
            <button
              type="button"
              onClick={() => onPick(m.userId)}
              className="flex w-full items-center justify-between rounded-lg px-3 py-3 text-left hover:bg-gray-50"
            >
              <span className="flex items-center gap-3">
                <Avatar name={m.name} size="md" />
                <span className="flex flex-col items-start">
                  <span className="text-sm font-medium text-gray-900">
                    {m.name}
                  </span>
                  <span className="text-xs text-gray-500">{m.email}</span>
                </span>
              </span>
              {m.userId === current && (
                <Check className="h-4 w-4 text-[#2E7D45]" />
              )}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
