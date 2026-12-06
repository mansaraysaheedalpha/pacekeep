import { describe, expect, it } from "vitest";

import {
  agreementLabel,
  agreementSendBlocker,
  applyClauseEdits,
  buildMergeValues,
  canCreateFromProposal,
  canManageAgreement,
  canTransitionAgreement,
  cleanManualValues,
  fieldsIn,
  fitSize,
  parseClauses,
  publishBlocker,
  resolveText,
  signedBlocker,
  sniffMatches,
  unresolvedFields,
  uploadError,
  wonOffer,
  type Clause,
} from "@/lib/agreements/logic";
import { TABEMPA_PHASE1_TEMPLATE } from "@/lib/agreements/default-template";

const clauses: Clause[] = [
  { id: "a", heading: "Parties", body: "Between {{company.legal_name}} and {{client.company}} at {{client.address}}.", locked: true },
  { id: "b", heading: "Fees", body: "Setup {{proposal.currency}} {{proposal.total_one_off}}.", locked: false },
];

describe("status transitions", () => {
  it("allows the agreed flow only", () => {
    expect(canTransitionAgreement("draft", "sent")).toBe(true);
    expect(canTransitionAgreement("draft", "signed")).toBe(true);
    expect(canTransitionAgreement("sent", "signed")).toBe(true);
    expect(canTransitionAgreement("sent", "cancelled")).toBe(true);
    expect(canTransitionAgreement("signed", "cancelled")).toBe(false);
    expect(canTransitionAgreement("cancelled", "draft")).toBe(false);
    expect(canTransitionAgreement("sent", "draft")).toBe(false);
  });
  it("needs an accepted proposal", () => {
    expect(canCreateFromProposal("accepted")).toBeNull();
    expect(canCreateFromProposal("sent")).toMatch(/accepted/);
  });
  it("labels", () => expect(agreementLabel(7)).toBe("A-0007"));
  it("offers Won only for open leads", () => {
    expect(wonOffer("negotiation")).toBe(true);
    expect(wonOffer("won")).toBe(false);
    expect(wonOffer("lost")).toBe(false);
  });
});

describe("merge fields", () => {
  it("finds fields once, in order", () => {
    expect(fieldsIn("{{a.b}} x {{ c.d }} {{a.b}}")).toEqual(["a.b", "c.d"]);
  });
  it("resolves known values and keeps unknown/empty ones visible", () => {
    expect(resolveText("Hi {{client.contact}}, {{client.address}}", { "client.contact": "Ama", "client.address": " " })).toBe("Hi Ama, {{client.address}}");
  });
  it("lists unresolved fields across clauses", () => {
    const v = { "company.legal_name": "Tabempa", "client.company": "Hotel X", "proposal.currency": "USD", "proposal.total_one_off": "1,500" };
    expect(unresolvedFields(clauses, v)).toEqual(["client.address"]);
  });
  it("blocks sending while fields are missing or no date", () => {
    expect(agreementSendBlocker({ clauses, values: {}, effectiveDate: null })).toMatch(/effective date/);
    expect(agreementSendBlocker({ clauses, values: {}, effectiveDate: "2026-12-01" })).toMatch(/client\.address/);
    const all = { "company.legal_name": "T", "client.company": "H", "client.address": "Freetown", "proposal.currency": "USD", "proposal.total_one_off": "1" };
    expect(agreementSendBlocker({ clauses, values: all, effectiveDate: "2026-12-01" })).toBeNull();
  });
  it("builds values from lead, proposal and branding", () => {
    const v = buildMergeValues({
      number: 3,
      effectiveDate: new Date("2026-12-05T00:00:00Z"),
      startDate: null,
      lead: { company: "Hotel X", contactName: "Ama K", email: null, phone: null },
      proposal: {
        number: 2, version: 1, currency: "USD",
        items: [
          { name: "Digital Foundation", billing: "one_off", quantity: 1, unitPrice: 1501 },
          { name: "Care Plan", billing: "monthly", quantity: 1, unitPrice: 120 },
        ],
      },
      workspaceName: "Tabempa",
      branding: { legalName: "Tabempa Engineering Limited", address: "Rokel\nSierra Leone", regNo: "R1", email: null, phone: null, signatory: "A Person, CEO" },
    });
    expect(v["client.company"]).toBe("Hotel X");
    expect(v["client.signatory"]).toBe("Ama K");
    expect(v["company.address"]).toBe("Rokel, Sierra Leone");
    expect(v["proposal.total_one_off"]).toBe("1,501");
    expect(v["proposal.deposit"]).toBe("751");
    expect(v["proposal.balance"]).toBe("750");
    expect(v["proposal.monthly"]).toBe("120");
    expect(v["proposal.number"]).toBe("P-0002");
    expect(v["proposal.items"]).toContain("- Care Plan: USD 120 per month");
    expect(v["agreement.number"]).toBe("A-0003");
    expect(v["agreement.date"]).toBe("5 December 2026");
    expect(v["agreement.start_date"]).toBe("");
  });
  it("checks hand-filled values", () => {
    expect(cleanManualValues({ "client.address": " 1 Road " })).toEqual({ ok: true, values: { "client.address": "1 Road" } });
    expect(cleanManualValues({ "bad key": "x" }).ok).toBe(false);
    expect(cleanManualValues({ "client.x": 5 }).ok).toBe(false);
  });
});

describe("clauses", () => {
  it("won't change a locked clause", () => {
    const r = applyClauseEdits(clauses, [{ id: "a", body: "Something else" }]);
    expect(r.ok).toBe(false);
  });
  it("allows unchanged text on a locked clause", () => {
    expect(applyClauseEdits(clauses, [{ id: "a", body: clauses[0].body }]).ok).toBe(true);
  });
  it("edits an unlocked clause without touching the original", () => {
    const r = applyClauseEdits(clauses, [{ id: "b", body: "New fee text" }]);
    expect(r.ok && r.clauses[1].body).toBe("New fee text");
    expect(clauses[1].body).toMatch(/Setup/);
  });
  it("rejects unknown clauses and empty text", () => {
    expect(applyClauseEdits(clauses, [{ id: "zz", body: "x" }]).ok).toBe(false);
    expect(applyClauseEdits(clauses, [{ id: "b", body: "  " }]).ok).toBe(false);
  });
  it("parses and de-duplicates ids", () => {
    const r = parseClauses([{ id: "x", heading: "A", body: "b" }, { id: "x", heading: "B", body: "c", locked: true }]);
    expect(r.ok && r.clauses.map((c) => c.id)).toEqual(["x", "xx"]);
    expect(r.ok && r.clauses[1].locked).toBe(true);
    expect(parseClauses("nope").ok).toBe(false);
  });
  it("blocks publishing empty or malformed templates", () => {
    expect(publishBlocker([])).toMatch(/at least one/);
    expect(publishBlocker([{ id: "a", heading: "", body: "x", locked: false }])).toMatch(/heading/);
    expect(publishBlocker([{ id: "a", heading: "H", body: "{{Bad Field}}", locked: false }])).toMatch(/Bad Field/);
    expect(publishBlocker(clauses)).toBeNull();
  });
  it("ships a publishable default template without client details", () => {
    expect(publishBlocker(TABEMPA_PHASE1_TEMPLATE.clauses)).toBeNull();
    const text = JSON.stringify(TABEMPA_PHASE1_TEMPLATE);
    expect(text).not.toMatch(/Palvin|Waterloo|1,500|SL110326/);
  });
});

describe("signed copy", () => {
  it("checks type and size", () => {
    expect(uploadError({ type: "application/pdf", size: 1000 })).toBeNull();
    expect(uploadError({ type: "image/jpeg", size: 10 * 1024 * 1024 })).toBeNull();
    expect(uploadError({ type: "image/jpeg", size: 10 * 1024 * 1024 + 1 })).toMatch(/10 MB/);
    expect(uploadError({ type: "image/gif", size: 10 })).toMatch(/PDF/);
    expect(uploadError({ type: "application/pdf", size: 0 })).toMatch(/empty/);
  });
  it("sniffs file headers", () => {
    expect(sniffMatches("application/pdf", new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe(true);
    expect(sniffMatches("application/pdf", new Uint8Array([0xff, 0xd8, 0xff]))).toBe(false);
    expect(sniffMatches("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(sniffMatches("image/png", new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(true);
  });
  it("fits photos to a 2000px long edge", () => {
    expect(fitSize(4000, 3000)).toEqual({ w: 2000, h: 1500 });
    expect(fitSize(1000, 3000)).toEqual({ w: 667, h: 2000 });
    expect(fitSize(800, 600)).toEqual({ w: 800, h: 600 });
  });
  it("needs a copy or an explicit no-copy note", () => {
    expect(signedBlocker({ hasCopy: true, noCopy: false, note: null })).toBeNull();
    expect(signedBlocker({ hasCopy: false, noCopy: false, note: null })).toMatch(/Upload/);
    expect(signedBlocker({ hasCopy: false, noCopy: true, note: "" })).toMatch(/note/);
    expect(signedBlocker({ hasCopy: false, noCopy: true, note: "Office file" })).toBeNull();
  });
});

describe("permissions", () => {
  it("admins, creators and lead owners", () => {
    expect(canManageAgreement({ userId: "u", role: "admin" }, { createdBy: null }, { ownerId: null })).toBe(true);
    expect(canManageAgreement({ userId: "u", role: "member" }, { createdBy: "u" }, { ownerId: null })).toBe(true);
    expect(canManageAgreement({ userId: "u", role: "member" }, { createdBy: "x" }, { ownerId: "u" })).toBe(true);
    expect(canManageAgreement({ userId: "u", role: "member" }, { createdBy: "x" }, { ownerId: "y" })).toBe(false);
  });
});
