// Minimal RFC 4180 CSV helpers (quoted fields, escaped quotes, CRLF).
// Client-safe: used by the import screen to parse and by the export
// route to serialise.

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

function esc(v: string): string {
  // Neutralise spreadsheet formula injection, then quote if needed.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows
    .map((r) => r.map((v) => esc(v === null || v === undefined ? "" : String(v))).join(","))
    .join("\r\n");
}

// Import columns, with header aliases for auto-mapping.
export const IMPORT_FIELDS = [
  { key: "company", label: "Company *", aliases: ["company", "business", "business name", "company name", "name", "organisation", "organization"] },
  { key: "contactName", label: "Contact person", aliases: ["contact", "contact name", "contact person", "person", "owner name"] },
  { key: "phone", label: "Phone / WhatsApp", aliases: ["phone", "phone number", "mobile", "whatsapp", "tel", "telephone"] },
  { key: "email", label: "Email", aliases: ["email", "e-mail", "email address"] },
  { key: "industry", label: "Industry", aliases: ["industry", "sector", "category", "type"] },
  { key: "source", label: "Source", aliases: ["source", "lead source", "channel"] },
  { key: "value", label: "Deal value", aliases: ["value", "deal value", "amount", "budget"] },
  { key: "notes", label: "Notes", aliases: ["notes", "note", "comments", "description", "address", "location"] },
] as const;
export type ImportFieldKey = (typeof IMPORT_FIELDS)[number]["key"];

export function guessMapping(headers: string[]): Record<ImportFieldKey, number | null> {
  const norm = headers.map((h) => h.trim().toLowerCase());
  const out = {} as Record<ImportFieldKey, number | null>;
  for (const f of IMPORT_FIELDS) {
    const idx = norm.findIndex((h) => (f.aliases as readonly string[]).includes(h));
    out[f.key] = idx >= 0 ? idx : null;
  }
  return out;
}
