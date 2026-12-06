import "server-only";

import { PDFDocument, StandardFonts, rgb, type PDFImage, type PDFPage } from "pdf-lib";

import { formatMoney } from "@/lib/crm/constants";
import { clean, fmtDate, hexToRgb, wrap, type QuotePdfInput } from "@/lib/crm/quote-pdf";
import { PROPOSAL_SECTIONS, offerNote, proposalLabel, proposalTotals, type Sections } from "@/lib/proposals/logic";

// Branded proposal PDF (A4), drawn the same way as the quotation PDF.

export type ProposalPdfInput = {
  number: number;
  version: number;
  currency: string;
  createdAt: Date;
  sentAt: Date | null;
  validUntil: Date | null;
  sections: Sections;
  items: {
    name: string;
    description: string | null;
    billing: string;
    quantity: number;
    unitPrice: number;
    offerGroup: string | null;
    regularPrice: number | null;
    regularAfterMonths: number | null;
    rate: number;
  }[];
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
const BOTTOM = M + 40; // keep clear of the footer

// Sections before the price table, and after it.
const BEFORE = ["situation", "solution", "included", "not_included"] as const;
const AFTER = ["timeline", "client_responsibilities", "payment_terms", "care_plan", "next_steps"] as const;

export function proposalFileName(p: { number: number; version: number }, company: string) {
  const safe = company.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `${proposalLabel(p.number, p.version).replace(" ", "-")}-${safe || "proposal"}.pdf`;
}

export async function renderProposalPdf(q: ProposalPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const label = proposalLabel(q.number, q.version);
  const b = q.branding;
  const company = b?.legalName || q.workspaceName;
  doc.setTitle(`Proposal ${label} - ${clean(q.lead.company)}`);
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
  const newPage = () => {
    page = doc.addPage([A4.w, A4.h]);
    y = A4.h - M;
  };
  const ensure = (h: number) => {
    if (y - h < BOTTOM) newPage();
  };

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
  right("PROPOSAL", A4.w - M, y - 14, 20, bold, accent);
  right(label, A4.w - M, y - 32, 11, bold);
  y = Math.min(ly, y - 46) - 8;
  page.drawRectangle({ x: M, y, width: A4.w - 2 * M, height: 2.5, color: accent });
  y -= 22;

  // ── Prepared for ──────────────────────────────────────────────────
  text("PREPARED FOR", M, y, 8, bold, GREY);
  right(`Date: ${fmtDate(q.sentAt ?? q.createdAt)}`, A4.w - M, y, 9.5);
  y -= 14;
  text(q.lead.company, M, y, 11, bold);
  if (q.validUntil) right(`Valid until: ${fmtDate(q.validUntil)}`, A4.w - M, y, 9.5);
  y -= 13;
  for (const l of [q.lead.contactName, q.lead.phone, q.lead.email].filter(Boolean) as string[]) {
    text(l, M, y, 9.5);
    y -= 12;
  }
  y -= 10;

  // ── Text sections ─────────────────────────────────────────────────
  const section = (key: string) => {
    const body = q.sections[key as keyof Sections]?.trim();
    if (!body) return;
    const title = PROPOSAL_SECTIONS.find((s) => s.key === key)!.label.toUpperCase();
    const lines = wrap(body, regular, 10, A4.w - 2 * M);
    ensure(32 + Math.min(lines.length, 3) * 13); // keep a title with its first lines
    y -= 8;
    text(title, M, y, 9, bold, accent);
    y -= 15;
    for (const l of lines) {
      ensure(13);
      text(l, M, y, 10);
      y -= 13;
    }
    y -= 6;
  };
  BEFORE.forEach(section);

  // ── Investment ────────────────────────────────────────────────────
  if (q.items.length) {
    ensure(90);
    y -= 8;
    text("INVESTMENT", M, y, 9, bold, accent);
    y -= 20;
    const cols = { desc: M + 6, qty: A4.w - M - 190, unit: A4.w - M - 95, amt: A4.w - M - 6 };
    const header = () => {
      page.drawRectangle({ x: M, y: y - 6, width: A4.w - 2 * M, height: 20, color: accent });
      const w = rgb(1, 1, 1);
      text("ITEM", cols.desc, y, 8.5, bold, w);
      right("QTY", cols.qty, y, 8.5, bold, w);
      right("PRICE", cols.unit, y, 8.5, bold, w);
      right("AMOUNT", cols.amt, y, 8.5, bold, w);
      y -= 24;
    };
    header();
    const descW = cols.qty - 40 - cols.desc;
    for (const it of q.items) {
      const per = it.billing === "monthly" ? " / month" : "";
      const name = wrap(it.name, bold, 9.5, descW);
      const desc = it.description ? wrap(it.description, regular, 8.5, descW) : [];
      const note = offerNote(it, q.currency);
      const noteL = note ? wrap(note, italic, 8.5, descW) : [];
      const rowH = name.length * 12 + desc.length * 11 + noteL.length * 11 + 8;
      if (y - rowH < BOTTOM + 20) {
        newPage();
        header();
      }
      let ry = y;
      name.forEach((l) => {
        text(l, cols.desc, ry, 9.5, bold);
        ry -= 12;
      });
      desc.forEach((l) => {
        text(l, cols.desc, ry, 8.5, regular, GREY);
        ry -= 11;
      });
      noteL.forEach((l) => {
        text(l, cols.desc, ry, 8.5, italic, accent);
        ry -= 11;
      });
      right(String(it.quantity), cols.qty, y, 9.5);
      right(`${formatMoney(it.unitPrice)}${per}`, cols.unit, y, 9.5);
      right(`${formatMoney(it.quantity * it.unitPrice)}${per}`, cols.amt, y, 9.5);
      const ruleY = ry + 6;
      page.drawLine({ start: { x: M, y: ruleY }, end: { x: A4.w - M, y: ruleY }, thickness: 0.5, color: RULE });
      y = ruleY - 14;
    }

    const t = proposalTotals(q.items);
    ensure(50);
    y -= 6;
    const tx = A4.w - M - 230;
    const row = (k: string, v: string) => {
      text(k, tx, y, 11, bold);
      right(v, A4.w - M, y, 11, bold);
      y -= 16;
    };
    page.drawLine({ start: { x: tx, y: y + 12 }, end: { x: A4.w - M, y: y + 12 }, thickness: 1.2, color: SLATE });
    if (t.oneOff || !t.monthly) row("Total (one-off)", `${q.currency} ${formatMoney(t.oneOff)}`);
    if (t.monthly) row("Monthly", `${q.currency} ${formatMoney(t.monthly)} / month`);
    y -= 6;
  }

  AFTER.forEach(section);

  // ── Signature ─────────────────────────────────────────────────────
  if (b?.signatory) {
    ensure(80);
    y -= 36;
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
    const fy = M - 10;
    p.drawLine({ start: { x: M, y: fy + 14 }, end: { x: A4.w - M, y: fy + 14 }, thickness: 0.5, color: RULE });
    const w = regular.widthOfTextAtSize(clean(footLine), 8);
    text(footLine, (A4.w - w) / 2, fy, 8, regular, GREY);
    if (pages.length > 1) right(`${i + 1} / ${pages.length}`, A4.w - M, fy, 8, regular, GREY);
  });

  return doc.save();
}

type Loaded = {
  number: number; version: number; currency: string; createdAt: Date; sentAt: Date | null; validUntil: Date | null; sections: unknown;
  items: ProposalPdfInput["items"];
  lead: ProposalPdfInput["lead"];
  workspace: { name: string; branding: ProposalPdfInput["branding"] };
};

/** Render a loaded proposal into a PDF response. */
export async function proposalPdfResponse(p: Loaded, download: boolean) {
  const bytes = await renderProposalPdf({
    number: p.number, version: p.version, currency: p.currency, createdAt: p.createdAt, sentAt: p.sentAt, validUntil: p.validUntil,
    sections: (p.sections ?? {}) as Sections, items: p.items, lead: p.lead,
    workspaceName: p.workspace.name, branding: p.workspace.branding,
  });
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${proposalFileName(p, p.lead.company)}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
