"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, MessageCircle, Pencil, Phone, Plus, Star } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { removeContactAction, saveContactAction, setPrimaryContactAction } from "@/app/_actions/contacts-payments";
import { whatsappChatUrl } from "@/lib/crm/constants";
import { INFLUENCE, INFLUENCE_LABEL, type Influence } from "@/lib/contacts/logic";
import { cn } from "@/lib/utils";

export type ClientContact = {
  id: string;
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
  isDecisionMaker: boolean;
  influence: Influence | null;
  notes: string | null;
  isPrimary: boolean;
};

type Form = { name: string; role: string; phone: string; email: string; isDecisionMaker: boolean; influence: Influence | ""; notes: string };
const EMPTY: Form = { name: "", role: "", phone: "", email: "", isDecisionMaker: false, influence: "", notes: "" };

export function PeopleSection({ leadId, contacts }: { leadId: string; contacts: ClientContact[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<ClientContact | "new" | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);

  function open(c: ClientContact | "new") {
    setEditing(c);
    setConfirmRemove(false);
    setForm(
      c === "new"
        ? EMPTY
        : { name: c.name, role: c.role ?? "", phone: c.phone ?? "", email: c.email ?? "", isDecisionMaker: c.isDecisionMaker, influence: c.influence ?? "", notes: c.notes ?? "" },
    );
  }

  async function run(fn: () => Promise<{ ok: boolean; error?: string }>, success: string) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fn();
      if (!res.ok) return showToast({ kind: "error", message: res.error ?? "Something went wrong." });
      showToast({ kind: "success", message: success });
      setEditing(null);
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const current = editing && editing !== "new" ? editing : null;

  return (
    <section className="mt-5 px-5">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">People</h2>
        <button type="button" onClick={() => open("new")} className="flex items-center gap-1 text-sm font-medium text-[#2E7D45]">
          <Plus className="h-4 w-4" /> Add person
        </button>
      </div>
      {contacts.length === 0 ? (
        <p className="text-sm text-gray-500">No one added yet. Add who decides, who influences, and who will use it.</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {contacts.map((c) => {
            const wa = c.phone ? whatsappChatUrl(c.phone) : null;
            return (
              <li key={c.id} className="px-4 py-2.5">
                <div className="flex items-start gap-2">
                  <button type="button" onClick={() => open(c)} className="min-w-0 flex-1 text-left">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-gray-900">
                      {c.name}
                      {c.isPrimary ? <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-normal text-gray-600">Main contact</span> : null}
                      {c.isDecisionMaker ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-normal text-amber-800">Decision-maker</span> : null}
                      {c.influence && c.influence !== "decides" ? <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-normal text-sky-800">{INFLUENCE_LABEL[c.influence]}</span> : null}
                    </p>
                    {c.role ? <p className="truncate text-xs text-gray-500">{c.role}</p> : null}
                  </button>
                  <div className="flex shrink-0 gap-1">
                    {c.phone ? (
                      <a href={`tel:${c.phone}`} aria-label={`Call ${c.name}`} className="grid h-9 w-9 place-items-center rounded-full border border-gray-200">
                        <Phone className="h-4 w-4" />
                      </a>
                    ) : null}
                    {wa ? (
                      <a href={wa} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${c.name}`} className="grid h-9 w-9 place-items-center rounded-full border border-gray-200">
                        <MessageCircle className="h-4 w-4 text-[#25D366]" />
                      </a>
                    ) : null}
                    {c.email ? (
                      <a href={`mailto:${c.email}`} aria-label={`Email ${c.name}`} className="grid h-9 w-9 place-items-center rounded-full border border-gray-200">
                        <Mail className="h-4 w-4" />
                      </a>
                    ) : null}
                    <button type="button" onClick={() => open(c)} aria-label={`Edit ${c.name}`} className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
                      <Pencil className="h-4 w-4 text-gray-500" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={current ? "Edit person" : "Add person"}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              () => saveContactAction(leadId, current?.id ?? null, { ...form, influence: form.influence || null }),
              current ? "Saved." : "Person added.",
            );
          }}
        >
          <div>
            <Label htmlFor="pc-name">Name</Label>
            <Input id="pc-name" value={form.name} onChange={(e) => set("name", e.target.value)} className="mt-1" required />
          </div>
          <div>
            <Label htmlFor="pc-role">Role / title</Label>
            <Input id="pc-role" value={form.role} onChange={(e) => set("role", e.target.value)} placeholder="e.g. Finance manager" className="mt-1" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="pc-phone">Phone</Label>
              <Input id="pc-phone" type="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label htmlFor="pc-email">Email</Label>
              <Input id="pc-email" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} className="mt-1" />
            </div>
          </div>
          <div>
            <p className="text-sm font-medium text-gray-700">Their say in the deal</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {INFLUENCE.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={form.influence === k}
                  onClick={() => set("influence", form.influence === k ? "" : k)}
                  className={cn("rounded-full border px-3 py-1 text-sm", form.influence === k ? "border-[#2E7D45] bg-[#2E7D45]/10 text-[#2E7D45]" : "border-gray-200 text-gray-700")}
                >
                  {INFLUENCE_LABEL[k]}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={form.isDecisionMaker || form.influence === "decides"} onChange={(e) => set("isDecisionMaker", e.target.checked)} />
            Decision-maker
          </label>
          <div>
            <Label htmlFor="pc-notes">Notes</Label>
            <Textarea id="pc-notes" rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} className="mt-1" />
          </div>
          <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
          {current && !current.isPrimary ? (
            <Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={() => void run(() => setPrimaryContactAction(current.id), "Main contact changed.")}>
              <Star className="mr-1 h-4 w-4" /> Make main contact
            </Button>
          ) : null}
          {current ? (
            confirmRemove ? (
              <div className="flex gap-2">
                <Button type="button" variant="ghost" className="flex-1" onClick={() => setConfirmRemove(false)}>Keep</Button>
                <Button type="button" className="flex-1 bg-red-600 hover:bg-red-700" disabled={busy} onClick={() => void run(() => removeContactAction(current.id), "Removed.")}>
                  Remove {current.name}
                </Button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmRemove(true)} className="w-full py-2 text-sm text-red-600">Remove person</button>
            )
          ) : null}
        </form>
      </Sheet>
    </section>
  );
}
