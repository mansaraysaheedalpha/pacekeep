import "server-only";

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

import { formatMoney } from "@/lib/crm/constants";
import { quoteNumberLabel, quoteTotals } from "@/lib/crm/quotes";

// Server-rendered quotation PDF (A4). Used instead of window.print(),
// which fails silently in many mobile browsers and installed (standalone)
// web apps.

export type QuotePdfInput = {
  number: number;
  currency: string;
  createdAt: Date;
  validUntil: Date | null;
  discount: number;
  taxPercent: number;
  notes: string | null;
  items: { description: string; quantity: number; unitPrice: number }[];
  lead: { company: string; contactName: string | null; phone: string | null; email: string | null };
  workspaceName: string;
  branding: {
    logo: string | null;
    legalName: string | null;
    tagline: string | null;
    address: string | null;
    email: string | null;
    phone: string | null;
    website: string | null;
    regNo: string | null;
    color: string | null;
    footer: string | null;
    signatory: string | null;
  } | null;
};

const A4 = { w: 595.28, h: 841.89 };
const M = 48; // page margin
const NAVY = rgb(0, 0.094, 0.329);
const SLATE = rgb(0.118, 0.161, 0.231);
const GREY = rgb(0.353, 0.396, 0.467);
const RULE = rgb(0.796, 0.835, 0.882);

export function hexToRgb(hex: string | null | undefined) {
  const m = hex && /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return rgb(0.18, 0.49, 0.27); // Pacekeep green
  return rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255);
}

// Standard PDF fonts only cover WinAnsi; replace what they can't draw.
export function clean(s: string): string {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—−]/g, "-")
    .replace(/…/g, "...")
    .replace(/•/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");
}

export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of clean(text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) line = next;
      else {
        if (line) out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

export const fmtDate = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export async function renderQuotePdf(q: QuotePdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const label = quoteNumberLabel(q.number);
  const b = q.branding;
  const company = b?.legalName || q.workspaceName;
  doc.setTitle(`Quotation ${label} - ${clean(q.lead.company)}`);
  doc.setAuthor(clean(company));
  doc.setCreator("Pacekeep");

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const accent = hexToRgb(b?.color);

  let logo: PDFImage | null = null;
  if (b?.logo) {
    const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(b.logo);
    if (m) {
      try {
        const bytes = Buffer.from(m[2], "base64");
        logo = m[1] === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      } catch {
        logo = null;
      }
    }
  }

  let page: PDFPage = doc.addPage([A4.w, A4.h]);
  let y = A4.h - M;
  const text = (s: string, x: number, yy: number, size: number, font = regular, color = SLATE) =>
    page.drawText(clean(s), { x, y: yy, size, font, color });
  const right = (s: string, xr: number, yy: number, size: number, font = regular, color = SLATE) =>
    text(s, xr - font.widthOfTextAtSize(clean(s), size), yy, size, font, color);

  // ── Letterhead ────────────────────────────────────────────────────
  let x = M;
  if (logo) {
    const h = 46;
    const w = Math.min(110, (logo.width / logo.height) * h);
    page.drawImage(logo, { x: M, y: y - h + 4, width: w, height: (w / logo.width) * logo.height });
    x = M + w + 12;
  }
  const blockW = A4.w - M - 150 - x;
  let ly = y - 10;
  for (const l of wrap(company.toUpperCase(), bold, 14, blockW)) {
    text(l, x, ly, 14, bold, NAVY);
    ly -= 16;
  }
  if (b?.tagline) {
    text(b.tagline, x, ly, 9, italic, accent);
    ly -= 12;
  }
  const contactLines = [
    ...(b?.address ? b.address.split("\n") : []),
    [b?.email, b?.phone].filter(Boolean).join("  |  "),
    b?.website ?? "",
  ].filter(Boolean);
  for (const l of contactLines) {
    for (const w of wrap(l, regular, 8.5, blockW)) {
      text(w, x, ly, 8.5, regular, GREY);
      ly -= 11;
    }
  }
  right("QUOTATION", A4.w - M, y - 14, 20, bold, accent);
  right(label, A4.w - M, y - 32, 11, bold);
  y = Math.min(ly, y - 46) - 8;
  page.drawRectangle({ x: M, y, width: A4.w - 2 * M, height: 2.5, color: accent });
  y -= 22;

  // ── Parties & dates ───────────────────────────────────────────────
  text("PREPARED FOR", M, y, 8, bold, GREY);
  right(`Date: ${fmtDate(q.createdAt)}`, A4.w - M, y, 9.5);
  y -= 14;
  text(q.lead.company, M, y, 11, bold);
  if (q.validUntil) right(`Valid until: ${fmtDate(q.validUntil)}`, A4.w - M, y, 9.5);
  y -= 13;
  for (const l of [q.lead.contactName, q.lead.phone, q.lead.email].filter(Boolean) as string[]) {
    text(l, M, y, 9.5);
    y -= 12;
  }
  y -= 14;

  // ── Line items ────────────────────────────────────────────────────
  const cols = { desc: M + 6, qty: A4.w - M - 190, unit: A4.w - M - 95, amt: A4.w - M - 6 };
  const header = () => {
    page.drawRectangle({ x: M, y: y - 6, width: A4.w - 2 * M, height: 20, color: accent });
    const w = rgb(1, 1, 1);
    text("DESCRIPTION", cols.desc, y, 8.5, bold, w);
    right("QTY", cols.qty, y, 8.5, bold, w);
    right("UNIT PRICE", cols.unit, y, 8.5, bold, w);
    right("AMOUNT", cols.amt, y, 8.5, bold, w);
    y -= 24;
  };
  header();
  const descW = cols.qty - 40 - cols.desc;
  for (const it of q.items) {
    const lines = wrap(it.description, regular, 9.5, descW);
    const rowH = lines.length * 12 + 8;
    if (y - rowH < M + 140) {
      page = doc.addPage([A4.w, A4.h]);
      y = A4.h - M;
      header();
    }
    lines.forEach((l, i) => text(l, cols.desc, y - i * 12, 9.5));
    right(String(it.quantity), cols.qty, y, 9.5);
    right(formatMoney(it.unitPrice), cols.unit, y, 9.5);
    right(formatMoney(it.quantity * it.unitPrice), cols.amt, y, 9.5);
    // Rule sits below the row's last line (baseline - 6), then a gap
    // before the next row's text.
    const ruleY = y - (lines.length - 1) * 12 - 6;
    page.drawLine({ start: { x: M, y: ruleY }, end: { x: A4.w - M, y: ruleY }, thickness: 0.5, color: RULE });
    y = ruleY - 14;
  }

  // ── Totals ────────────────────────────────────────────────────────
  const t = quoteTotals(q.items, q.discount, q.taxPercent);
  const money = (n: number) => `${q.currency} ${formatMoney(n)}`;
  y -= 8;
  const tx = A4.w - M - 210;
  const row = (k: string, v: string, strong = false) => {
    text(k, tx, y, strong ? 11 : 9.5, strong ? bold : regular, strong ? SLATE : GREY);
    right(v, A4.w - M, y, strong ? 11 : 9.5, strong ? bold : regular);
    y -= strong ? 16 : 14;
  };
  row("Subtotal", money(t.subtotal));
  if (t.discount) row("Discount", `-${money(t.discount)}`);
  if (t.tax) row(`Tax (${q.taxPercent}%)`, money(t.tax));
  page.drawLine({ start: { x: tx, y: y + 10 }, end: { x: A4.w - M, y: y + 10 }, thickness: 1.2, color: SLATE });
  y -= 4;
  row("Total", money(t.total), true);

  // ── Terms ─────────────────────────────────────────────────────────
  if (q.notes) {
    y -= 12;
    text("TERMS & NOTES", M, y, 8, bold, GREY);
    y -= 13;
    for (const l of wrap(q.notes, regular, 9.5, A4.w - 2 * M)) {
      if (y < M + 60) {
        page = doc.addPage([A4.w, A4.h]);
        y = A4.h - M;
      }
      text(l, M, y, 9.5);
      y -= 12;
    }
  }

  // ── Signature ─────────────────────────────────────────────────────
  if (b?.signatory && y > M + 110) {
    y -= 40;
    page.drawLine({ start: { x: M, y }, end: { x: M + 200, y }, thickness: 0.6, color: GREY });
    y -= 12;
    for (const l of wrap(b.signatory, regular, 9, 260)) {
      text(l, M, y, 9);
      y -= 11;
    }
    text(company, M, y, 9, regular, GREY);
  }

  // ── Footer on every page ──────────────────────────────────────────
  const city = b?.address?.split("\n").pop();
  const footLine = [company, b?.regNo ? `Reg. No. ${b.regNo}` : null, city].filter(Boolean).join("  |  ");
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    page = p;
    let fy = M - 10;
    if (i === pages.length - 1 && b?.footer) {
      const fl = wrap(b.footer, regular, 8.5, A4.w - 2 * M);
      let by = M + 10 + fl.length * 11;
      for (const l of fl) {
        text(l, M, by, 8.5);
        by -= 11;
      }
    }
    p.drawLine({ start: { x: M, y: fy + 14 }, end: { x: A4.w - M, y: fy + 14 }, thickness: 0.5, color: RULE });
    const w = regular.widthOfTextAtSize(clean(footLine), 8);
    text(footLine, (A4.w - w) / 2, fy, 8, regular, GREY);
    if (pages.length > 1) right(`${i + 1} / ${pages.length}`, A4.w - M, fy, 8, regular, GREY);
    fy -= 0;
  });

  return doc.save();
}
