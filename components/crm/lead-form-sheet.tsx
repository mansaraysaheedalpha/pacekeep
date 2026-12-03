"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { createLeadAction, updateLeadAction } from "@/app/_actions/leads";
import { INDUSTRY_SUGGESTIONS } from "@/lib/crm/constants";
import { leadFieldsSchema, type LeadFieldsInput } from "@/lib/crm/schemas";
import type { ClientMember } from "@/components/current-plan/types";

export type LeadFormValues = {
  company: string;
  contactName: string;
  phone: string;
  email: string;
  industry: string;
  source: string;
  value: string;
  ownerId: string;
  nextFollowUpOn: string;
  nextAction: string;
  notes: string;
};

export function emptyLeadForm(ownerId: string): LeadFormValues {
  return {
    company: "",
    contactName: "",
    phone: "",
    email: "",
    industry: "",
    source: "",
    value: "",
    ownerId,
    nextFollowUpOn: "",
    nextAction: "",
    notes: "",
  };
}

// Create / edit a lead. `leadId` present → edit mode.
export function LeadFormSheet({
  open,
  onClose,
  members,
  initial,
  leadId,
}: {
  open: boolean;
  onClose: () => void;
  members: ClientMember[];
  initial: LeadFormValues;
  leadId?: string;
}) {
  const router = useRouter();
  const [v, setV] = useState<LeadFormValues>(initial);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [saving, setSaving] = useState(false);

  const set =
    (k: keyof LeadFormValues) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setV((prev) => ({ ...prev, [k]: e.target.value }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const input: LeadFieldsInput = { ...v };
    const check = leadFieldsSchema.safeParse(input);
    if (!check.success) {
      const out: Record<string, string> = {};
      for (const i of check.error.issues) {
        const k = i.path[0];
        if (typeof k === "string" && !out[k]) out[k] = i.message;
      }
      setErrors(out);
      return;
    }
    setSaving(true);
    try {
      const res = leadId
        ? await updateLeadAction({ ...input, id: leadId })
        : await createLeadAction(input);
      if (!res.ok) {
        setErrors(res.fieldErrors);
        return;
      }
      showToast({ kind: "success", message: leadId ? "Lead saved." : "Lead added." });
      onClose();
      if (!leadId) {
        setV(initial);
        router.push(`/crm/${res.data.id}`);
      } else {
        router.refresh();
      }
    } catch {
      showNetworkErrorToast();
    } finally {
      setSaving(false);
    }
  }

  const field = (
    k: keyof LeadFormValues,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <div>
      <Label htmlFor={`lead-${k}`}>{label}</Label>
      <Input
        id={`lead-${k}`}
        value={v[k]}
        onChange={set(k)}
        invalid={Boolean(errors[k])}
        className="mt-1"
        {...props}
      />
      {errors[k] ? <p className="mt-1 text-xs text-red-600">{errors[k]}</p> : null}
    </div>
  );

  return (
    <Sheet open={open} onClose={onClose} title={leadId ? "Edit lead" : "New lead"}>
      <form onSubmit={onSubmit} className="space-y-3" noValidate>
        {field("company", "Company *", { autoFocus: !leadId, placeholder: "e.g. Palm Beach Hotel" })}
        {field("contactName", "Contact person")}
        <div className="grid grid-cols-2 gap-3">
          {field("phone", "Phone / WhatsApp", { type: "tel", placeholder: "+232…" })}
          {field("email", "Email", { type: "email" })}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            {field("industry", "Industry", { list: "lead-industries" })}
            <datalist id="lead-industries">
              {INDUSTRY_SUGGESTIONS.map((i) => (
                <option key={i} value={i} />
              ))}
            </datalist>
          </div>
          {field("source", "Source", { placeholder: "Referral, walk-in…" })}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {field("value", "Deal value", { inputMode: "numeric", placeholder: "0" })}
          {field("nextFollowUpOn", "Next follow-up", { type: "date" })}
        </div>
        {field("nextAction", "Next action", { placeholder: "e.g. Send revised quote" })}
        <div>
          <Label htmlFor="lead-owner">Owner</Label>
          <select
            id="lead-owner"
            value={v.ownerId}
            onChange={set("ownerId")}
            className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-base"
          >
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="lead-notes">Notes / requirements</Label>
          <Textarea
            id="lead-notes"
            value={v.notes}
            onChange={set("notes")}
            rows={3}
            className="mt-1"
          />
        </div>
        {errors.form ? <p className="text-sm text-red-600">{errors.form}</p> : null}
        <div className="flex gap-2 pt-1">
          <Button type="button" variant="ghost" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={saving}>
            {saving ? "Saving…" : leadId ? "Save" : "Add lead"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
