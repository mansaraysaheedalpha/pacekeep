import "server-only";

import { PDFDocument, StandardFonts, rgb, type PDFImage, type PDFPage } from "pdf-lib";

import { clean, fmtDate, hexToRgb, wrap, type QuotePdfInput } from "@/lib/crm/quote-pdf";
import { agreementLabel, parseClauses, resolveText, type MergeValues } from "@/lib/agreements/logic";

// Branded agreement PDF (A4), same letterhead and footer as proposals,
// with signature blocks for both parties.

export type AgreementPdfInput = {
  number: number;
  status: string;
  title: string;
  clauses: unknown;
  values: MergeValues;
  effectiveDate: Date | null;
  lead: { company: string; contactName: string | null };
  workspaceName: string;
  branding: QuotePdfInput["branding"];
};

const A4 = { w: 595.28, h: 841.89 };
const M = 48;
const NAVY = rgb(0, 0.094, 0.329);
const SLATE = rgb(0.118, 0.161, 0.231);
const GREY = rgb(0.353, 0.396, 0.467);
const RULE = rgb(0.796, 0.835, 0.882);
const BOTTOM = M + 40;

export function agreementFileName(number: number, company: string) {
  const safe = company.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `${agreementLabel(number)}-${safe || "agreement"}.pdf`;
}

export async function renderAgreementPdf(q: AgreementPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const label = agreementLabel(q.number);
  const b = q.branding;
  const company = b?.legalName || q.workspaceName;
  doc.setTitle(`Agreement ${label} - ${clean(q.lead.company)}`);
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
  const ensure = (h: number) => {
    if (y - h < BOTTOM) {
      page = doc.addPage([A4.w, A4.h]);
      y = A4.h - M;
    }
  };

  // ── Letterhead ────────────────────────────────────────────────────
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
  right("AGREEMENT", A4.w - M, y - 14, 20, bold, accent);
  right(label, A4.w - M, y - 32, 11, bold);
  if (q.status === "draft") right("DRAFT - NOT FOR SIGNATURE", A4.w - M, y - 46, 8, bold, rgb(0.75, 0.2, 0.2));
  if (q.status === "cancelled") right("CANCELLED", A4.w - M, y - 46, 8, bold, rgb(0.75, 0.2, 0.2));
  y = Math.min(ly, y - 52) - 8;
  page.drawRectangle({ x: M, y, width: A4.w - 2 * M, height: 2.5, color: accent });
  y -= 24;

  // ── Title ─────────────────────────────────────────────────────────
  for (const l of wrap(q.title.toUpperCase(), bold, 12, A4.w - 2 * M)) {
    text(l, M, y, 12, bold, NAVY);
    y -= 15;
  }
  y -= 2;
  text(`Effective date: ${q.effectiveDate ? fmtDate(q.effectiveDate) : "(not set)"}`, M, y, 9.5, regular, GREY);
  y -= 20;

  // ── Clauses ───────────────────────────────────────────────────────
  const parsed = parseClauses(q.clauses);
  const clauses = parsed.ok ? parsed.clauses : [];
  const W = A4.w - 2 * M;
  clauses.forEach((c, n) => {
    const heading = `${n + 1}. ${resolveText(c.heading, q.values)}`;
    const paras = resolveText(c.body, q.values).split("\n").filter((p) => p.trim());
    const first = paras[0] ? wrap(paras[0], regular, 9.5, W).length : 0;
    ensure(30 + Math.min(first, 3) * 12.5);
    y -= 4;
    text(heading.toUpperCase(), M, y, 9.5, bold, accent);
    y -= 15;
    for (const para of paras) {
      const bullet = /^\s*[-•]\s+/.test(para);
      const body = bullet ? para.replace(/^\s*[-•]\s+/, "") : para;
      const indent = bullet ? 12 : 0;
      // "Label: text" paragraphs get a bold label, like the paper template.
      const lm = !bullet ? /^([^:\n]{2,60}):\s+/.exec(body) : null;
      const lines = wrap(body, regular, 9.5, W - indent);
      lines.forEach((l, i) => {
        ensure(12.5);
        if (bullet && i === 0) text("-", M + 2, y, 9.5);
        if (lm && i === 0 && l.startsWith(clean(lm[1]))) {
          const head = `${clean(lm[1])}:`;
          text(head, M + indent, y, 9.5, bold);
          text(l.slice(head.length), M + indent + bold.widthOfTextAtSize(head, 9.5), y, 9.5);
        } else {
          text(l, M + indent, y, 9.5);
        }
        y -= 12.5;
      });
      y -= 3;
    }
    y -= 6;
  });

  // ── Signatures ────────────────────────────────────────────────────
  ensure(170);
  y -= 6;
  text(`${clauses.length + 1}. SIGNATURES`, M, y, 9.5, bold, accent);
  y -= 22;
  const colW = (W - 30) / 2;
  const sig = (x0: number, title: string, name: string, role: string) => {
    let yy = y;
    for (const l of wrap(title, bold, 9, colW)) {
      text(l, x0, yy, 9, bold);
      yy -= 12;
    }
    yy -= 22;
    const line = (k: string, v: string) => {
      text(k, x0, yy, 9, regular, GREY);
      const kx = x0 + regular.widthOfTextAtSize(k, 9) + 4;
      if (v) text(v, kx, yy + 2, 9.5);
      page.drawLine({ start: { x: kx, y: yy - 2 }, end: { x: x0 + colW, y: yy - 2 }, thickness: 0.5, color: GREY });
      yy -= 26;
    };
    line("Signature:", "");
    line("Full name:", name);
    line("Title:", role);
    line("Date:", "");
    return yy;
  };
  const [sName, ...sRole] = (q.values["company.signatory"] || b?.signatory || "").split(",");
  const y1 = sig(M, `FOR CLIENT (${q.values["client.company"] || q.lead.company})`.toUpperCase(), q.values["client.signatory"] ?? "", "");
  const y2 = sig(M + colW + 30, `FOR ${company}`.toUpperCase(), (sName ?? "").trim(), sRole.join(",").trim());
  y = Math.min(y1, y2);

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
    text(label, M, fy, 8, regular, GREY);
    if (pages.length > 1) right(`${i + 1} / ${pages.length}`, A4.w - M, fy, 8, regular, GREY);
  });

  return doc.save();
}
