"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ClientMember } from "@/components/current-plan/types";
import { emptyLeadForm, LeadFormSheet } from "./lead-form-sheet";

export function AddLeadButton({
  members,
  currentUserId,
}: {
  members: ClientMember[];
  currentUserId: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus className="mr-1 h-4 w-4" /> Add lead
      </Button>
      <LeadFormSheet
        open={open}
        onClose={() => setOpen(false)}
        members={members}
        initial={emptyLeadForm(currentUserId)}
      />
    </>
  );
}
