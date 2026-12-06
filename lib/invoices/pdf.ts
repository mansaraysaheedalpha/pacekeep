import "server-only";

import { PDFDocument, StandardFonts, rgb, type PDFImage, type PDFPage } from "pdf-lib";

import { clean, fmtDate, hexToRgb, wrap, type QuotePdfInput } from "@/lib/crm/quote-pdf";
import { invoiceLabel, PAY_STATE_LABEL, type PayState } from "@/lib/invoices/logic";

// Branded invoice PDF (A4): same letterhead and footer as proposals/agreements.

export type InvoicePdfInput = {
  number: number;
  state: PayState;
  currency: string;
  issuedOn: Date;
  dueOn: Date;
  periodStart: Date | null;
  periodEnd: Date | null;
  notes: string | null;
  lines: { description: string; quantity: number; unitPrice: number }[];
  total: number;
  paid: number;
  balance: number;
  lead: { company: string; contactName: string | null; phone: string | null; email: string | null };
  workspaceName: string;
  branding: QuotePdfInput["branding"];
};

const A4 = { w: 595.28, h: 841.89 };
const M = 48;
const NAVY = rgb(0, 0.094, 0.329);
const SLATE = rgb(0.118, 0.161, 0.231);
const GREY = rgb(0.353, 0.396, 0.467);
const RULE = rgb(0.796, 0.835, 0.882);
const RED = rgb(0.75, 0.2, 0.2);

export function invoiceFileName(number: number, company: string) {
  const safe = company.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `${invoiceLabel(number)}-${safe || "invoice"}.pdf`;
}

export async function renderInvoicePdf(q: InvoicePdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const label = invoiceLabel(q.number);
  const b = q.branding;
  const company = b?.legalName || q.workspaceName;
  doc.setTitle(`Invoice ${label} - ${clean(q.lead.company)}`);
  doc.setAuthor(clean(company));
  doc.setCreator("Pacekeep");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const accent = hexToRgb(b?.color);
  const money = (n: number) => `${q.currency} ${n.toLocaleString("en-US")}`;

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
  const text = (s: string, x: number, yy: number, size: number, font = regular, color = SLATE) => page.drawText(clean(s), { x, y: yy, size, font, color });
  const right = (s: string, xr: number, yy: number, size: number, font = regular, color = SLATE) =>
    text(s, xr - font.widthOfTextAtSize(clean(s), size), yy, size, font, color);
  const ensure = (h: number) => {
    if (y - h < M + 40) {
      page = doc.addPage([A4.w, A4.h]);
      y = A4.h - M;
    }
  };

  // Letterhead
  let x = M;
  if (logo) {
    const h = 46;
    const w = Math.min(110, (logo.width / logo.height) * h);
    page.drawImage(logo, { x: M, y: y - h + 4, width: w, height: (w / logo.width) * logo.height });
    x = M + w + 12;
  }
  const blockW = A4.w - M - 170 - x;
  let ly = y - 10;
  for (const l of wrap(company.toUpperCase(), bold, 14, blockW)) {
    text(l, x, ly, 14, bold, NAVY);
    ly -= 16;
  }
  if (b?.tagline) {
    text(b.tagline, x, ly, 9, italic, accent);
    ly -= 12;
  }
  const contactLines = [...(b?.address ? b.address.split("\n") : []), [b?.email, b?.phone].filter(Boolean).join("  |  "), b?.website ?? ""].filter(Boolean);
  for (const l of contactLines) {
    for (const w of wrap(l, regular, 8.5, blockW)) {
      text(w, x, ly, 8.5, regular, GREY);
      ly -= 11;
    }
  }
  right("INVOICE", A4.w - M, y - 14, 20, bold, accent);
  right(label, A4.w - M, y - 32, 11, bold);
  if (q.state === "draft") right("DRAFT", A4.w - M, y - 46, 8, bold, RED);
  else if (q.state === "void") right("VOID", A4.w - M, y - 46, 8, bold, RED);
  else right(PAY_STATE_LABEL[q.state].toUpperCase(), A4.w - M, y - 46, 8, bold, q.state === "paid" ? accent : RED);
  y = Math.min(ly, y - 52) - 8;
  page.drawRectangle({ x: M, y, width: A4.w - 2 * M, height: 2.5, color: accent });
  y -= 24;

  // Bill to + dates
  text("BILL TO", M, y, 8.5, bold, GREY);
  const meta: [string, string][] = [["Issued", q.state === "draft" ? "Not issued yet" : fmtDate(q.issuedOn)], ["Due", fmtDate(q.dueOn)]];
  if (q.periodStart && q.periodEnd) meta.push(["Period", `${fmtDate(q.periodStart)} - ${fmtDate(q.periodEnd)}`]);
  let my = y;
  for (const [k, v] of meta) {
    right(v, A4.w - M, my, 9.5, bold);
    right(`${k}:`, A4.w - M - 150, my, 9.5, regular, GREY);
    my -= 14;
  }
  y -= 14;
  for (const l of [q.lead.company, q.lead.contactName, q.lead.phone, q.lead.email].filter(Boolean) as string[]) {
    text(l, M, y, l === q.lead.company ? 10.5 : 9.5, l === q.lead.company ? bold : regular);
    y -= 13;
  }
  y = Math.min(y, my) - 16;

  // Lines
  const W = A4.w - 2 * M;
  const cQty = M + W - 200;
  const cUnit = M + W - 100;
  page.drawRectangle({ x: M, y: y - 6, width: W, height: 20, color: accent });
  text("DESCRIPTION", M + 6, y, 8.5, bold, rgb(1, 1, 1));
  right("QTY", cQty, y, 8.5, bold, rgb(1, 1, 1));
  right("UNIT", cUnit, y, 8.5, bold, rgb(1, 1, 1));
  right("AMOUNT", M + W - 6, y, 8.5, bold, rgb(1, 1, 1));
  y -= 24;
  for (const l of q.lines) {
    const ls = wrap(l.description, regular, 9.5, W - 230);
    ensure(ls.length * 12.5 + 8);
    ls.forEach((t, i) => text(t, M + 6, y - i * 12.5, 9.5));
    right(String(l.quantity), cQty, y, 9.5);
    right(l.unitPrice.toLocaleString("en-US"), cUnit, y, 9.5);
    right((l.unitPrice * l.quantity).toLocaleString("en-US"), M + W - 6, y, 9.5);
    y -= ls.length * 12.5 + 4;
    page.drawLine({ start: { x: M, y: y + 6 }, end: { x: M + W, y: y + 6 }, thickness: 0.5, color: RULE });
    y -= 6;
  }

  // Totals
  ensure(80);
  y -= 6;
  const row = (k: string, v: string, strong = false) => {
    right(k, M + W - 130, y, strong ? 10.5 : 9.5, strong ? bold : regular, strong ? NAVY : GREY);
    right(v, M + W - 6, y, strong ? 10.5 : 9.5, strong ? bold : regular, strong ? NAVY : SLATE);
    y -= 16;
  };
  row("Total", money(q.total));
  if (q.paid > 0) row("Paid", money(q.paid));
  row("Balance due", money(q.balance), true);
  y -= 6;
  if (q.balance > 0 && q.state !== "void") {
    text(`Please pay by ${fmtDate(q.dueOn)}, quoting ${label}.`, M, y, 9.5, italic, GREY);
    y -= 18;
  }
  if (q.notes) {
    for (const l of wrap(q.notes, regular, 9.5, W)) {
      ensure(13);
      text(l, M, y, 9.5);
      y -= 12.5;
    }
  }

  // Footer: company line on every page, payment details (branding footer) on the last.
  const city = b?.address?.split("\n").pop();
  const footLine = [company, b?.regNo ? `Reg. No. ${b.regNo}` : null, city].filter(Boolean).join("  |  ");
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    page = p;
    const fy = M - 10;
    if (i === pages.length - 1 && b?.footer) {
      const fl = b.footer.split("\n").flatMap((l) => wrap(l, regular, 8.5, W));
      fl.forEach((l, n) => text(l, M, fy + 26 + (fl.length - 1 - n) * 11, 8.5, regular, GREY));
    }
    p.drawLine({ start: { x: M, y: fy + 14 }, end: { x: A4.w - M, y: fy + 14 }, thickness: 0.5, color: RULE });
    const w = regular.widthOfTextAtSize(clean(footLine), 8);
    text(footLine, (A4.w - w) / 2, fy, 8, regular, GREY);
    text(label, M, fy, 8, regular, GREY);
    if (pages.length > 1) right(`${i + 1} / ${pages.length}`, A4.w - M, fy, 8, regular, GREY);
  });
  return doc.save();
}
