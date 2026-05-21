"use client";

import { useEffect, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";

// Single-field edit sheet shared by Change name / Change email / Change password.
// A second optional field shows when `requireCurrentPassword` is true.

export function EditFieldSheet({
  open,
  onClose,
  title,
  label,
  initialValue = "",
  type = "text",
  autoComplete,
  requireCurrentPassword = false,
  submitLabel = "Save",
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  label: string;
  initialValue?: string;
  type?: "text" | "email" | "password";
  autoComplete?: string;
  requireCurrentPassword?: boolean;
  submitLabel?: string;
  onSubmit: (params: {
    value: string;
    currentPassword?: string;
  }) => Promise<{ ok: true } | { ok: false; field?: "value" | "currentPassword"; message: string }>;
}) {
  const [value, setValue] = useState(initialValue);
  const [currentPassword, setCurrentPassword] = useState("");
  const [valueError, setValueError] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (open) {
      setValue(initialValue);
      setCurrentPassword("");
      setValueError(null);
      setPwError(null);
    }
  }, [open, initialValue]);

  function close() {
    onClose();
  }

  function onSave() {
    setValueError(null);
    setPwError(null);
    startTransition(async () => {
      const result = await onSubmit({
        value,
        currentPassword: requireCurrentPassword ? currentPassword : undefined,
      });
      if (result.ok) {
        close();
        return;
      }
      if (result.field === "currentPassword") setPwError(result.message);
      else setValueError(result.message);
    });
  }

  return (
    <Sheet open={open} onClose={close} title={title}>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="edit-field">{label}</Label>
          <Input
            id="edit-field"
            type={type}
            autoComplete={autoComplete}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            invalid={!!valueError}
            autoFocus
          />
          {valueError && <p className="text-sm text-red-600">{valueError}</p>}
        </div>
        {requireCurrentPassword ? (
          <div className="space-y-1.5">
            <Label htmlFor="edit-current-pw">Current password</Label>
            <Input
              id="edit-current-pw"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              invalid={!!pwError}
            />
            {pwError && <p className="text-sm text-red-600">{pwError}</p>}
          </div>
        ) : null}
        <div className="flex gap-2 pt-1">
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
            onClick={onSave}
            disabled={pending}
          >
            {pending ? "Saving…" : submitLabel}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
