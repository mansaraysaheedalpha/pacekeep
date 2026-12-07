"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Check, Pencil, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import {
  confirmCompanyFactAction,
  deleteCompanyFactAction,
  saveCompanyFactAction,
} from "@/app/_actions/company-facts";
import { FACT_CATEGORIES, STRATEGY_CATEGORIES, categoryInfo, isFactStale, type FactCategory } from "@/lib/company-facts";

export type FactRow = {
  id: string;
  category: string;
  title: string;
  body: string;
  reviewBy: string | null;
  updatedAt: string;
  updatedByName: string | null;
};

const REVIEW_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Doesn't go out of date" },
  { value: "7", label: "In 1 week" },
  { value: "30", label: "In 1 month" },
  { value: "90", label: "In 3 months" },
  { value: "180", label: "In 6 months" },
  { value: "365", label: "In 1 year" },
];

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

type Draft = { id?: string; category: FactCategory; title: string; body: string; review: string };

export function CompanyFactsScreen({ canEdit, facts, strategy = false, sources }: {
  canEdit: boolean; facts: FactRow[]; strategy?: boolean; sources?: ReactNode;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stale = facts.filter((f) => isFactStale(f.reviewBy));
  const categories = strategy ? STRATEGY_CATEGORIES.map(categoryInfo) : FACT_CATEGORIES;

  function openNew(category: FactCategory) {
    const d = categoryInfo(category).reviewDays;
    setError(null);
    setDraft({ category, title: "", body: "", review: d ? String(d) : "" });
  }

  function openEdit(f: FactRow) {
    const d = categoryInfo(f.category).reviewDays;
    setError(null);
    setDraft({
      id: f.id,
      category: f.category as FactCategory,
      title: f.title,
      body: f.body,
      // Saving an edit counts as a fresh check, so restart the clock.
      review: f.reviewBy || d ? String(d ?? 90) : "",
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const res = await saveCompanyFactAction({
        id: draft.id,
        category: draft.category,
        title: draft.title,
        body: draft.body,
        reviewInDays: draft.review ? Number(draft.review) : null,
      });
      if (!res.ok) return setError(res.error);
      showToast({ kind: "success", message: "Entry saved." });
      setDraft(null);
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setBusy(false);
    }
  }

  async function confirm(f: FactRow) {
    const days = categoryInfo(f.category).reviewDays ?? 90;
    try {
      const res = await confirmCompanyFactAction({ id: f.id, reviewInDays: days });
      if (!res.ok) return showToast({ kind: "error", message: res.error });
      showToast({ kind: "success", message: "Marked as still true." });
      router.refresh();
    } catch {
      showNetworkErrorToast();
    }
  }

  async function remove(f: FactRow) {
    if (!window.confirm(`Remove “${f.title}”?`)) return;
    try {
      const res = await deleteCompanyFactAction({ id: f.id });
      if (!res.ok) return showToast({ kind: "error", message: res.error });
      setDraft(null);
      router.refresh();
    } catch {
      showNetworkErrorToast();
    }
  }

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-sm bg-gray-50 pb-24">
      <header className="flex items-center gap-2 px-4 pt-5">
        <Link href={strategy ? "/marketing" : "/settings"} aria-label={strategy ? "Back to Marketing" : "Back to settings"} className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-xl font-semibold text-gray-900">{strategy ? "Marketing strategy" : "Company Knowledge"}</h1>
      </header>
      <p className="mt-1 px-5 text-sm text-gray-600">
        {strategy ? "Plan what to promote, who to reach, and how to measure progress." : "What your team and the AI tools know about your business. Add review dates for information that changes."}
      </p>

      {stale.length > 0 ? (
        <div className="mx-5 mt-4 flex gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            {stale.length === 1 ? "1 fact needs" : `${stale.length} facts need`} a review. Until then the assistant treats{" "}
            {stale.length === 1 ? "it" : "them"} as possibly out of date.
          </p>
        </div>
      ) : null}

      <div className="mt-4 space-y-5 px-5">
        {sources}
        {categories.map((c) => {
          const items = facts.filter((f) => categoryInfo(f.category).key === c.key);
          return (
            <section key={c.key} aria-labelledby={`cat-${c.key}`}>
              <div className="mb-1.5 flex items-center justify-between">
                <h2 id={`cat-${c.key}`} className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  {c.label}
                </h2>
                {canEdit ? (
                  <button type="button" onClick={() => openNew(c.key)} className="flex items-center gap-1 text-sm font-medium text-[#2E7D45]">
                    <Plus className="h-4 w-4" /> Add
                  </button>
                ) : null}
              </div>
              {items.length === 0 ? (
                <p className="rounded-xl border border-dashed border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-500">{c.hint}</p>
              ) : (
                <ul className="space-y-2">
                  {items.map((f) => {
                    const isStale = isFactStale(f.reviewBy);
                    return (
                      <li key={f.id} id={`fact-${f.id}`} className={`scroll-mt-4 rounded-xl border bg-white px-3 py-2.5 wrap-anywhere ${isStale ? "border-amber-300" : "border-gray-200"}`}>
                        <div className="flex items-start gap-2">
                          <p className="min-w-0 flex-1 font-medium text-gray-900">{f.title}</p>
                          {canEdit ? (
                            <button type="button" aria-label={`Edit ${f.title}`} onClick={() => openEdit(f)} className="text-gray-400 hover:text-gray-700">
                              <Pencil className="h-4 w-4" />
                            </button>
                          ) : null}
                        </div>
                        <p className="mt-0.5 whitespace-pre-wrap text-sm text-gray-700">{f.body}</p>
                        <p className={`mt-1.5 text-xs ${isStale ? "font-medium text-amber-700" : "text-gray-400"}`}>
                          {isStale
                            ? `Needs review since ${fmtDate(f.reviewBy!)}`
                            : f.reviewBy
                              ? `Review by ${fmtDate(f.reviewBy)}`
                              : `Updated ${fmtDate(f.updatedAt)}`}
                          {f.updatedByName ? ` · ${f.updatedByName}` : ""}
                        </p>
                        {isStale && canEdit ? (
                          <div className="mt-2 flex gap-2">
                            <button type="button" onClick={() => confirm(f)} className="flex items-center gap-1 rounded-md border border-[#2E7D45] px-2.5 py-1 text-xs font-medium text-[#2E7D45]">
                              <Check className="h-3.5 w-3.5" /> Still true
                            </button>
                            <button type="button" onClick={() => openEdit(f)} className="rounded-md border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700">
                              Update
                            </button>
                            <button type="button" onClick={() => remove(f)} className="rounded-md border border-gray-200 px-2.5 py-1 text-xs font-medium text-red-600">
                              Remove
                            </button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      <Sheet open={draft !== null} onClose={() => setDraft(null)} title={draft?.id ? "Edit entry" : "New entry"}>
        {draft ? (
          <form onSubmit={save} className="space-y-3" noValidate>
            <div>
              <Label htmlFor="fact-cat">Category</Label>
              <select
                id="fact-cat"
                value={draft.category}
                onChange={(e) => setDraft({ ...draft, category: e.target.value as FactCategory })}
                className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-base"
              >
                {categories.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="fact-title">Title</Label>
              <Input
                id="fact-title"
                value={draft.title}
                maxLength={120}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder={draft.category === "marketing_plan" ? "e.g. First quarter marketing plan" : draft.category === "customers" ? "e.g. Small retail businesses" : "e.g. Website package"}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="fact-body">Details</Label>
              <Textarea
                id="fact-body"
                rows={5}
                value={draft.body}
                maxLength={4000}
                onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                placeholder={categoryInfo(draft.category).hint}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="fact-review">Check it again</Label>
              <select
                id="fact-review"
                value={draft.review}
                onChange={(e) => setDraft({ ...draft, review: e.target.value })}
                className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-base"
              >
                {REVIEW_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-gray-500">When this date passes, the fact is flagged for review.</p>
            </div>
            {error ? <p className="text-sm text-red-600">{error}</p> : null}
            <div className="flex gap-2 pt-1">
              {draft.id ? (
                <Button
                  type="button"
                  variant="ghost"
                  aria-label="Remove entry"
                  onClick={() => {
                    const f = facts.find((x) => x.id === draft.id);
                    if (f) void remove(f);
                  }}
                >
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
              ) : null}
              <Button type="button" variant="ghost" className="flex-1" onClick={() => setDraft(null)}>
                Cancel
              </Button>
              <Button type="submit" className="flex-1" disabled={busy || !draft.title.trim() || !draft.body.trim()}>
                {busy ? "Saving…" : "Save"}
              </Button>
            </div>
          </form>
        ) : null}
      </Sheet>
    </main>
  );
}
