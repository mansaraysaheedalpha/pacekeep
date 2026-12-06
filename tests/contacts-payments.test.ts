import { describe, expect, it } from "vitest";

import { cleanContact, nextPrimary, primaryLeadFields, reconcilePrimary, sortContacts } from "@/lib/contacts/logic";
import { balanceDue, canDeletePayment, cleanPayment, collectedSince, paymentText, totalsByCurrency } from "@/lib/payments/logic";

describe("cleanContact", () => {
  it("needs a name", () => {
    expect(cleanContact({ name: "  " }).ok).toBe(false);
  });
  it("trims and blanks", () => {
    const r = cleanContact({ name: " Aminata ", role: "", phone: "+232 76 000000", email: null });
    expect(r).toEqual({ ok: true, value: { name: "Aminata", role: null, phone: "+232 76 000000", email: null, isDecisionMaker: false, influence: null, notes: null } });
  });
  it("rejects bad email, phone and influence", () => {
    expect(cleanContact({ name: "A", email: "nope" }).ok).toBe(false);
    expect(cleanContact({ name: "A", phone: "abc" }).ok).toBe(false);
    expect(cleanContact({ name: "A", influence: "boss" }).ok).toBe(false);
  });
  it("decides implies decision-maker", () => {
    const r = cleanContact({ name: "A", influence: "decides" });
    expect(r.ok && r.value.isDecisionMaker).toBe(true);
  });
});

describe("primary contact", () => {
  it("maps to lead fields", () => {
    expect(primaryLeadFields({ name: "A", phone: "1", email: null })).toEqual({ contactName: "A", phone: "1", email: null });
  });
  it("creates a primary when the lead has details and none exists", () => {
    expect(reconcilePrimary({ contactName: "A", phone: null, email: null }, [])).toEqual({ op: "create", data: { name: "A", phone: null, email: null } });
    expect(reconcilePrimary({ contactName: null, phone: "076", email: null }, [])?.op).toBe("create");
    expect(reconcilePrimary({ contactName: null, phone: null, email: null }, [])).toBeNull();
  });
  it("updates a stale primary, leaves a matching one", () => {
    const row = { id: "c1", name: "A", phone: "1", email: null, isPrimary: true };
    expect(reconcilePrimary({ contactName: "A", phone: "1", email: null }, [row])).toBeNull();
    expect(reconcilePrimary({ contactName: "A", phone: "2", email: null }, [row])).toEqual({ op: "update", id: "c1", data: { name: "A", phone: "2", email: null } });
    // Lead name cleared: keep the person's name.
    expect(reconcilePrimary({ contactName: null, phone: "1", email: null }, [row])).toBeNull();
  });
  it("promotes the oldest remaining contact", () => {
    expect(nextPrimary([])).toBeNull();
    expect(nextPrimary([{ id: "b", createdAt: "2026-02-01" }, { id: "a", createdAt: "2026-01-01" }])?.id).toBe("a");
  });
  it("sorts primary, then decision-makers, then name", () => {
    const xs = sortContacts([
      { name: "Z", isPrimary: false, isDecisionMaker: true },
      { name: "B", isPrimary: false, isDecisionMaker: false },
      { name: "Y", isPrimary: true, isDecisionMaker: false },
      { name: "A", isPrimary: false, isDecisionMaker: false },
    ]);
    expect(xs.map((x) => x.name)).toEqual(["Y", "Z", "A", "B"]);
  });
});

describe("cleanPayment", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const ok = { amount: "1,500", currency: "sle", receivedOn: "2026-12-01", method: "orange_money" };
  it("accepts a valid payment", () => {
    const r = cleanPayment(ok, now);
    expect(r.ok && r.value.amount).toBe(1500);
    expect(r.ok && r.value.currency).toBe("SLE");
  });
  it("rejects bad amounts, dates, methods and currencies", () => {
    expect(cleanPayment({ ...ok, amount: 0 }, now).ok).toBe(false);
    expect(cleanPayment({ ...ok, amount: 12.5 }, now).ok).toBe(false);
    expect(cleanPayment({ ...ok, amount: "abc" }, now).ok).toBe(false);
    expect(cleanPayment({ ...ok, receivedOn: "2026-02-30" }, now).ok).toBe(false);
    expect(cleanPayment({ ...ok, receivedOn: "2027-01-01" }, now).ok).toBe(false);
    expect(cleanPayment({ ...ok, method: "cheque" }, now).ok).toBe(false);
    expect(cleanPayment({ ...ok, currency: "XYZ" }, now).ok).toBe(false);
  });
});

describe("payment totals", () => {
  const ps = [
    { amount: 100, currency: "SLE", receivedOn: new Date("2026-11-01") },
    { amount: 50, currency: "USD", receivedOn: new Date("2026-12-02") },
    { amount: 200, currency: "SLE", receivedOn: new Date("2026-12-03") },
  ];
  it("groups by currency", () => {
    expect(totalsByCurrency(ps)).toEqual([{ currency: "SLE", total: 300 }, { currency: "USD", total: 50 }]);
  });
  it("filters by period", () => {
    expect(collectedSince(ps, new Date("2026-12-01"))).toEqual({ count: 2, byCurrency: [{ currency: "SLE", total: 200 }, { currency: "USD", total: 50 }] });
    expect(collectedSince(ps, null).count).toBe(3);
  });
  it("balance due", () => {
    expect(balanceDue(null, 10)).toBeNull();
    expect(balanceDue(1000, 300)).toBe(700);
    expect(balanceDue(1000, 1300)).toBe(0);
  });
  it("text", () => {
    expect(paymentText({ amount: 1500, currency: "SLE", method: "cash", receivedOn: new Date("2026-12-01T00:00:00Z") })).toBe("Payment received: SLE 1,500 by Cash on 2026-12-01.");
  });
});

describe("canDeletePayment", () => {
  it("admin, recorder or lead owner", () => {
    expect(canDeletePayment({ userId: "u", role: "admin" }, { recordedBy: "x" }, { ownerId: "y" })).toBe(true);
    expect(canDeletePayment({ userId: "u", role: "member" }, { recordedBy: "u" }, { ownerId: "y" })).toBe(true);
    expect(canDeletePayment({ userId: "u", role: "member" }, { recordedBy: "x" }, { ownerId: "u" })).toBe(true);
    expect(canDeletePayment({ userId: "u", role: "member" }, { recordedBy: "x" }, { ownerId: "y" })).toBe(false);
  });
});
