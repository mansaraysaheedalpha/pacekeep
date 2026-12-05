"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ClipboardPaste, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { showNetworkErrorToast, showToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { importLeadsAction } from "@/app/_actions/leads";
import { guessMapping, parseCsv } from "@/lib/crm/csv";
import { INDUSTRY_SUGGESTIONS } from "@/lib/crm/constants";
import type { ClientMember } from "@/components/current-plan/types";

// Spreadsheet-style bulk entry: type a row, Enter for the next, Tab
// between cells, or paste rows straight from Excel / Google Sheets /
// WhatsApp. Saved through the same path as CSV import (duplicates
// skipped), so there's no need to build the list in another tool first.

const COLS = [
  { key: "company", label: "Business *", width: "min-w-[180px]", placeholder: "Seaside Hotel" },
  { key: "contactName", label: "Contact", width: "min-w-[140px]", placeholder: "Fatima Kamara" },
  { key: "phone", label: "WhatsApp / phone", width: "min-w-[150px]", placeholder: "+232 76 000000" },
  { key: "industry", label: "Sector", width: "min-w-[130px]", placeholder: "Hospitality" },
  { key: "source", label: "Source", width: "min-w-[120px]", placeholder: "Walk-in" },
  { key: "value", label: "Value", width: "min-w-[100px]", placeholder: "20000" },
  { key: "notes", label: "Location / needs", width: "min-w-[220px]", placeholder: "Lumley · needs booking site" },
  { key: "email", label: "Email", width: "min-w-[180px]", placeholder: "" },
] as const;

type ColKey = (typeof COLS)[number]["key"];
type RowData = Record<ColKey, string> & { id: number };

let nextId = 1;
const emptyRow = (): RowData => ({
  id: nextId++,
  company: "",
  contactName: "",
  phone: "",
  industry: "",
  source: "",
  value: "",
  notes: "",
  email: "",
});

const isBlank = (r: RowData) => COLS.every((c) => !r[c.key].trim());

export function QuickAddScreen({
  members,
  currentUserId,
  existingCompanies,
}: {
  members: ClientMember[];
  currentUserId: string;
  existingCompanies: string[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState<RowData[]>(() => [emptyRow(), emptyRow(), emptyRow()]);
  const [ownerId, setOwnerId] = useState(currentUserId);
  const [saving, setSaving] = useState(false);
  const cells = useRef(new Map<string, HTMLInputElement>());

  const existing = useMemo(() => new Set(existingCompanies.map((c) => c.trim().toLowerCase())), [existingCompanies]);

  // Duplicate flags: already in the CRM, or repeated within this grid.
  const status = useMemo(() => {
    const seen = new Map<string, number>();
    return rows.map((r) => {
      const key = r.company.trim().toLowerCase();
      if (!key) return isBlank(r) ? "blank" : "missing";
      if (existing.has(key)) return "exists";
      if (seen.has(key)) return "repeat";
      seen.set(key, r.id);
      return "ok";
    });
  }, [rows, existing]);
  const ready = status.filter((s) => s === "ok").length;
  const dupes = status.filter((s) => s === "exists" || s === "repeat").length;
  const missing = status.filter((s) => s === "missing").length;

  const focus = (rowIdx: number, col: number) =>
    requestAnimationFrame(() => cells.current.get(`${rowIdx}:${col}`)?.focus());

  function setCell(rowIdx: number, key: ColKey, value: string) {
    setRows((rs) => rs.map((r, i) => (i === rowIdx ? { ...r, [key]: value } : r)));
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>, rowIdx: number, col: number) {
    if (e.key === "Enter") {
      e.preventDefault();
      // Enter → same column, next row (adding one at the end).
      if (rowIdx === rows.length - 1) setRows((rs) => [...rs, emptyRow()]);
      focus(rowIdx + 1, e.shiftKey ? col : 0);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (rowIdx < rows.length - 1) focus(rowIdx + 1, col);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (rowIdx > 0) focus(rowIdx - 1, col);
    }
  }

  // Paste several cells / rows (tab-separated from a sheet, CSV, or one
  // business per line) starting at the focused cell.
  function onPaste(e: React.ClipboardEvent<HTMLInputElement>, rowIdx: number, col: number) {
    const text = e.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text.trim()) && !(text.includes(",") && text.includes("\n"))) return; // single value: normal paste
    e.preventDefault();
    const grid = text.includes("\t")
      ? text.replace(/\r/g, "").split("\n").filter((l) => l.trim()).map((l) => l.split("\t"))
      : parseCsv(text).filter((r) => r.some((c) => c.trim()));
    if (grid.length === 0) return;

    // A header row from a sheet? Map columns by name instead of position.
    const mapping = guessMapping(grid[0]);
    const byHeader = mapping.company !== null && Object.values(mapping).filter((v) => v !== null).length >= 2;
    const body = byHeader ? grid.slice(1) : grid;
    const parsed = body.map((cellsInRow) => {
      const r = emptyRow();
      if (byHeader) {
        for (const c of COLS) {
          const idx = mapping[c.key as keyof typeof mapping];
          if (idx !== null && idx !== undefined) r[c.key] = (cellsInRow[idx] ?? "").trim();
        }
      } else {
        cellsInRow.forEach((v, j) => {
          const c = COLS[(byHeader ? 0 : col) + j];
          if (c) r[c.key] = v.trim();
        });
      }
      return r;
    });

    setRows((rs) => {
      const out = [...rs];
      parsed.forEach((p, k) => {
        const at = rowIdx + k;
        if (at < out.length && !byHeader && col > 0) {
          // Fill into existing rows from the focused column onward.
          const merged = { ...out[at] };
          for (const c of COLS.slice(col)) if (p[c.key]) merged[c.key] = p[c.key];
          out[at] = merged;
        } else if (at < out.length && isBlank(out[at])) {
          out[at] = p;
        } else {
          out.splice(at, 0, p);
        }
      });
      if (!isBlank(out[out.length - 1])) out.push(emptyRow());
      return out;
    });
    showToast({ kind: "success", message: `Pasted ${parsed.length} row${parsed.length === 1 ? "" : "s"}.` });
  }

  function removeRow(rowIdx: number) {
    setRows((rs) => (rs.length === 1 ? [emptyRow()] : rs.filter((_, i) => i !== rowIdx)));
  }

  async function save() {
    const toSave = rows.filter((_, i) => status[i] === "ok");
    if (toSave.length === 0) return;
    setSaving(true);
    try {
      const res = await importLeadsAction({
        rows: toSave.map((r) => ({
          company: r.company.trim(),
          contactName: r.contactName,
          phone: r.phone,
          email: r.email,
          industry: r.industry,
          source: r.source || "Quick add",
          value: r.value,
          notes: r.notes,
        })),
        ownerId: ownerId || undefined,
        skipDuplicates: true,
        via: "quick_add",
      });
      if (!res.ok) {
        showToast({ kind: "error", message: res.fieldErrors.form ?? "Couldn't save the leads." });
        return;
      }
      const { created, skipped } = res.data;
      showToast({
        kind: "success",
        message: `${created} lead${created === 1 ? "" : "s"} added${skipped ? `, ${skipped} already in the CRM` : ""}.`,
      });
      // Keep rows that weren't saved (duplicates / missing name) so nothing typed is lost.
      setRows((rs) => {
        const left = rs.filter((_, i) => status[i] !== "ok" && status[i] !== "blank");
        return [...left, emptyRow(), emptyRow()];
      });
      router.refresh();
    } catch {
      showNetworkErrorToast();
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto w-full min-h-screen max-w-screen-xl bg-gray-50 pb-28">
      <header className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-3">
        <Link href="/crm" aria-label="Back to sales" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 text-lg font-semibold text-gray-900">Quick add leads</h1>
      </header>

      <section className="px-5 pt-3 text-sm text-gray-600">
        <p>
          Type one business per row. <kbd className="rounded border bg-white px-1 text-xs">Enter</kbd> starts the next row,{" "}
          <kbd className="rounded border bg-white px-1 text-xs">Tab</kbd> moves across.
        </p>
        <p className="mt-1 flex items-start gap-1.5 text-xs text-gray-500">
          <ClipboardPaste className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Paste rows from Excel, Google Sheets or a list (one business per line). Columns with headers like &ldquo;Business
          Name&rdquo; or &ldquo;Phone&rdquo; are matched automatically.
        </p>
      </section>

      <div className="mt-3 overflow-x-auto px-5">
        <table className="min-w-full border-separate border-spacing-0 overflow-hidden rounded-xl border border-gray-200 bg-white text-sm">
          <thead>
            <tr className="bg-gray-50 text-left text-xs text-gray-500">
              <th className="sticky left-0 z-10 w-8 bg-gray-50 px-2 py-2 font-medium">#</th>
              {COLS.map((c) => (
                <th key={c.key} className={cn("px-2 py-2 font-medium", c.width, c.key === "company" && "sticky left-8 z-10 bg-gray-50")}>
                  {c.label}
                </th>
              ))}
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const st = status[i];
              return (
                <tr key={r.id} className={cn(st === "exists" || st === "repeat" ? "bg-amber-50" : st === "missing" ? "bg-red-50" : "")}>
                  <td className="sticky left-0 z-10 border-t border-gray-100 bg-inherit px-2 text-center text-xs text-gray-400">{i + 1}</td>
                  {COLS.map((c, j) => (
                    <td
                      key={c.key}
                      className={cn("border-t border-l border-gray-100 p-0", c.key === "company" && "sticky left-8 z-10 bg-white")}
                    >
                      <input
                        ref={(el) => {
                          if (el) cells.current.set(`${i}:${j}`, el);
                          else cells.current.delete(`${i}:${j}`);
                        }}
                        value={r[c.key]}
                        onChange={(e) => setCell(i, c.key, e.target.value)}
                        onKeyDown={(e) => onKeyDown(e, i, j)}
                        onPaste={(e) => onPaste(e, i, j)}
                        placeholder={i === 0 ? c.placeholder : ""}
                        aria-label={`Row ${i + 1} ${c.label}`}
                        list={c.key === "industry" ? "qa-industries" : undefined}
                        inputMode={c.key === "value" ? "numeric" : c.key === "phone" ? "tel" : undefined}
                        enterKeyHint="next"
                        className={cn(
                          "h-10 w-full bg-transparent px-2 text-sm outline-none placeholder:text-gray-300 focus:bg-[#2E7D45]/5 focus:ring-2 focus:ring-inset focus:ring-[#2E7D45]",
                          c.key === "company" && "font-medium",
                        )}
                      />
                      {c.key === "company" && (st === "exists" || st === "repeat" || st === "missing") ? (
                        <span className={cn("block px-2 pb-1 text-[11px]", st === "missing" ? "text-red-600" : "text-amber-700")}>
                          {st === "exists" ? "Already in the CRM, will be skipped" : st === "repeat" ? "Repeated above" : "Business name needed"}
                        </span>
                      ) : null}
                    </td>
                  ))}
                  <td className="border-t border-l border-gray-100 text-center">
                    <button type="button" aria-label={`Remove row ${i + 1}`} onClick={() => removeRow(i)} className="p-2 text-gray-300 hover:text-red-600">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <datalist id="qa-industries">
          {INDUSTRY_SUGGESTIONS.map((i) => (
            <option key={i} value={i} />
          ))}
        </datalist>
        <button
          type="button"
          onClick={() => {
            setRows((rs) => [...rs, emptyRow()]);
            focus(rows.length, 0);
          }}
          className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-[#2E7D45]"
        >
          <Plus className="h-4 w-4" /> Add row
        </button>
      </div>

      {/* Sticky save bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-gray-200 bg-white px-5 py-3 shadow-[0_-2px_8px_rgba(0,0,0,0.04)]">
        <div className="mx-auto flex max-w-screen-xl flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 text-sm">
            <span className="font-semibold text-gray-900">{ready} ready</span>
            {dupes ? <span className="text-amber-700"> · {dupes} duplicate{dupes === 1 ? "" : "s"}</span> : null}
            {missing ? <span className="text-red-600"> · {missing} need a name</span> : null}
          </div>
          <label className="flex items-center gap-1.5 text-sm text-gray-600">
            Owner
            <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="h-9 rounded-md border border-gray-300 bg-white px-2 text-sm">
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <Button onClick={save} disabled={saving || ready === 0}>
            {saving ? "Saving…" : `Save ${ready} lead${ready === 1 ? "" : "s"}`}
          </Button>
        </div>
      </div>
    </main>
  );
}
