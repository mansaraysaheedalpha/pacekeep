"use client";

import { useEffect } from "react";
import { cn } from "@/lib/utils";

// Bottom sheet on mobile (phone-first), centered modal on >= sm.
// Implemented in plain React so we don't drag in another dep mid-slice.
//
// Closes on:
//   - backdrop click
//   - Escape key
//   - parent setting `open` to false
//
// Locks page scroll while open.
export function Sheet({
  open,
  onClose,
  children,
  title,
  ariaLabel,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  title?: string;
  ariaLabel?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel ?? title ?? "Dialog"}
    >
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
      />
      <div
        className={cn(
          "relative z-10 w-full max-w-md rounded-t-2xl bg-white shadow-2xl",
          "sm:rounded-2xl sm:mb-0 sm:max-w-md sm:w-[28rem]",
          "animate-in fade-in slide-in-from-bottom-4 duration-150",
        )}
      >
        {title ? (
          <div className="border-b border-gray-100 px-5 py-4">
            <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          </div>
        ) : null}
        <div className="max-h-[80vh] overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}
