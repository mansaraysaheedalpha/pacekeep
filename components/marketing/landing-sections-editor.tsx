"use client";

import { useState } from "react";
import { field } from "@/components/marketing/styles";
import { LANDING_LIMITS } from "@/lib/marketing/landing/limits";

type Row = { key: number; heading: string; body: string };
const small = "min-h-9 rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs font-medium text-gray-800 disabled:opacity-40";

// Add, remove and reorder up to 8 sections. Rows are submitted as parallel
// sectionHeading / sectionBody fields in display order.
export function LandingSectionsEditor({ initial }: { initial: { heading: string; body: string }[] }) {
  const [rows, setRows] = useState<Row[]>(() => initial.map((row, key) => ({ ...row, key })));
  const [nextKey, setNextKey] = useState(initial.length);
  const update = (index: number, patch: Partial<Row>) => setRows((all) => all.map((row, i) => i === index ? { ...row, ...patch } : row));
  const move = (index: number, by: number) => setRows((all) => {
    const copy = [...all];
    const [row] = copy.splice(index, 1);
    copy.splice(index + by, 0, row);
    return copy;
  });
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="font-medium">Sections ({rows.length} of {LANDING_LIMITS.sections})</legend>
      {rows.map((row, index) => (
        <div key={row.key} className="min-w-0 space-y-2 rounded-lg border border-gray-200 p-3">
          <label className="block">Section {index + 1} heading
            <input className={field} name="sectionHeading" required maxLength={LANDING_LIMITS.sectionHeading}
              value={row.heading} onChange={(event) => update(index, { heading: event.target.value })} />
          </label>
          <label className="block">Section {index + 1} text <span className="text-xs text-gray-600">(blank line = new paragraph)</span>
            <textarea className={field} name="sectionBody" rows={4} required maxLength={LANDING_LIMITS.sectionBody}
              value={row.body} onChange={(event) => update(index, { body: event.target.value })} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={small} disabled={index === 0} onClick={() => move(index, -1)}>Move up</button>
            <button type="button" className={small} disabled={index === rows.length - 1} onClick={() => move(index, 1)}>Move down</button>
            <button type="button" className={`${small} text-red-700`} onClick={() => setRows((all) => all.filter((_, i) => i !== index))}>Remove section</button>
          </div>
        </div>
      ))}
      <button type="button" className={small} disabled={rows.length >= LANDING_LIMITS.sections}
        onClick={() => { setRows((all) => [...all, { key: nextKey, heading: "", body: "" }]); setNextKey(nextKey + 1); }}>
        Add section
      </button>
    </fieldset>
  );
}
