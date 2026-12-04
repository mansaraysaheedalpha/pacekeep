"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ClientMember } from "@/components/current-plan/types";
import { emptyLeadForm, LeadFormSheet } from "./lead-form-sheet";

export function AddLeadButton({
  members,
  currentUserId,
  autoOpen = false,
}: {
  members: ClientMember[];
  currentUserId: string;
  autoOpen?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // /crm?new=1 (the Today screen's "Add lead" quick action) opens the form.
  useEffect(() => {
    if (!autoOpen) return;
    setOpen(true);
    const url = new URL(window.location.href);
    url.searchParams.delete("new");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, [autoOpen]);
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
