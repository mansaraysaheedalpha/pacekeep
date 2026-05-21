"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { generateJoinCodeAction } from "@/app/_actions/join-codes";
import {
  JOIN_CODE_EXPIRY_OPTIONS,
  JOIN_CODE_MAX_USES_OPTIONS,
  type JoinCodeExpiryOption,
  type JoinCodeMaxUsesOption,
} from "@/lib/zod-schemas";

const EXPIRY_LABEL: Record<JoinCodeExpiryOption, string> = {
  never: "Never",
  "1h": "1 hour",
  "24h": "24 hours",
  "7d": "7 days",
};

const MAX_USES_LABEL: Record<JoinCodeMaxUsesOption, string> = {
  unlimited: "Unlimited",
  "1": "1",
  "2": "2",
  "5": "5",
  "10": "10",
};

export function GenerateCodeSheet({
  open,
  onClose,
  prefix,
}: {
  open: boolean;
  onClose: () => void;
  prefix: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [expiresIn, setExpiresIn] = useState<JoinCodeExpiryOption>("24h");
  const [maxUses, setMaxUses] = useState<JoinCodeMaxUsesOption>("unlimited");
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setExpiresIn("24h");
    setMaxUses("unlimited");
    setError(null);
  }

  function close() {
    reset();
    onClose();
  }

  function onGenerate() {
    setError(null);
    startTransition(async () => {
      const res = await generateJoinCodeAction({ expiresIn, maxUses });
      if (res.ok) {
        router.refresh();
        close();
        return;
      }
      setError(res.fieldErrors.form ?? "Could not generate code.");
    });
  }

  return (
    <Sheet open={open} onClose={close} title="Generate join code">
      <div className="space-y-5">
        <PillRow
          label="Expires in"
          options={JOIN_CODE_EXPIRY_OPTIONS}
          value={expiresIn}
          render={(o) => EXPIRY_LABEL[o]}
          onChange={setExpiresIn}
        />
        <PillRow
          label="Max uses"
          options={JOIN_CODE_MAX_USES_OPTIONS}
          value={maxUses}
          render={(o) => MAX_USES_LABEL[o]}
          onChange={setMaxUses}
        />
        <p className="text-xs text-gray-500">
          Code will look like{" "}
          <span className="font-mono text-gray-700">{prefix}-XXXX-XXXX</span>.
        </p>
        {error ? (
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="flex-1"
            onClick={close}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="lg"
            className="flex-1"
            onClick={onGenerate}
            disabled={pending}
          >
            {pending ? "Generating…" : "Generate code"}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

function PillRow<T extends string>({
  label,
  options,
  value,
  render,
  onChange,
}: {
  label: string;
  options: readonly T[];
  value: T;
  render: (o: T) => string;
  onChange: (v: T) => void;
}) {
  return (
    <div>
      <p className="mb-2 text-sm font-medium text-gray-800">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const active = value === o;
          return (
            <button
              key={o}
              type="button"
              onClick={() => onChange(o)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
                active
                  ? "border-[#2E7D45] bg-[#2E7D45] text-white"
                  : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
              )}
            >
              {render(o)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
