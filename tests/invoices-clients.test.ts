import { describe, expect, it } from "vitest";

import {
  balanceToInvoice, cleanLines, depositSplit, invoiceBalance, invoiceLabel, invoiceTotal, owedByCurrency,
  payState, periodBounds, periodKey, plansNeedingCareInvoice,
} from "@/lib/invoices/logic";
import {
  addMonthsUtc, defaultUpdatesPerMonth, foundingEndDate, monthlyUsage, mrrByCurrency, prefillFromItems, priceOn, renewalDate, setupPriceBlocker, withinDays,
} from "@/lib/clients/logic";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("invoices", () => {
  it("labels and totals", () => {
    expect(invoiceLabel(7)).toBe("INV-0007");
    expect(invoiceTotal([{ quantity: 2, unitPrice: 100 }, { quantity: 1, unitPrice: 50 }])).toBe(250);
    expect(invoiceBalance(250, 300)).toBe(0);
  });

  it("derives pay state", () => {
    const today = d("2026-12-06");
    const inv = { status: "issued", dueOn: d("2026-12-10") };
    expect(payState(inv, 100, 0, today)).toBe("unpaid");
    expect(payState(inv, 100, 40, today)).toBe("part_paid");
    expect(payState(inv, 100, 100, today)).toBe("paid");
    expect(payState({ status: "issued", dueOn: d("2026-12-05") }, 100, 40, today)).toBe("overdue");
    expect(payState({ status: "issued", dueOn: d("2026-12-06") }, 100, 0, today)).toBe("unpaid");
    expect(payState({ status: "issued", dueOn: d("2026-12-01") }, 100, 100, today)).toBe("paid");
    expect(payState({ status: "void", dueOn: d("2026-12-01") }, 100, 0, today)).toBe("void");
    expect(payState({ status: "draft", dueOn: d("2026-12-01") }, 100, 0, today)).toBe("draft");
  });

  it("sums owed and overdue, skipping void and drafts", () => {
    const today = d("2026-12-06");
    const r = owedByCurrency([
      { status: "issued", currency: "USD", dueOn: d("2026-12-01"), total: 500, paid: 200 },
      { status: "issued", currency: "USD", dueOn: d("2026-12-30"), total: 100, paid: 0 },
      { status: "void", currency: "USD", dueOn: d("2026-12-01"), total: 999, paid: 0 },
      { status: "draft", currency: "SLE", dueOn: d("2026-12-01"), total: 999, paid: 0 },
    ], today);
    expect(r.owed).toEqual([{ currency: "USD", total: 400 }]);
    expect(r.overdue).toEqual([{ currency: "USD", total: 300, count: 1 }]);
  });

  it("splits deposit and balance", () => {
    expect(depositSplit(1001)).toEqual({ deposit: 501, balance: 500 });
    expect(balanceToInvoice(1000, 500)).toBe(500);
    expect(balanceToInvoice(1000, 1200)).toBe(0);
  });

  it("care periods are idempotent", () => {
    expect(periodKey(d("2026-02-14"))).toBe("2026-02");
    expect(periodBounds("2026-02").end.toISOString().slice(0, 10)).toBe("2026-02-28");
    const plans = [
      { id: "a", status: "active", startedOn: d("2026-01-01") },
      { id: "b", status: "active", startedOn: d("2026-01-01") },
      { id: "c", status: "ended", startedOn: d("2026-01-01") },
      { id: "e", status: "active", startedOn: d("2026-03-01") },
      { id: "f", status: "active", startedOn: d("2026-01-01") },
    ];
    const existing = [
      { carePlanId: "a", periodKey: "2026-02", status: "issued" },
      { carePlanId: "f", periodKey: "2026-02", status: "void" },
    ];
    expect(plansNeedingCareInvoice(plans, existing, "2026-02").map((p) => p.id)).toEqual(["b", "f"]);
  });

  it("cleans lines", () => {
    expect(cleanLines([{ description: "Site", quantity: "1", unitPrice: "1,200" }])).toEqual({ ok: true, lines: [{ description: "Site", quantity: 1, unitPrice: 1200 }] });
    expect(cleanLines([]).ok).toBe(false);
    expect(cleanLines([{ description: "", unitPrice: 5 }]).ok).toBe(false);
  });
});

describe("clients", () => {
  it("renewal and founding dates", () => {
    expect(renewalDate(d("2026-01-31")).toISOString().slice(0, 10)).toBe("2027-01-31");
    expect(addMonthsUtc(d("2026-01-31"), 1).toISOString().slice(0, 10)).toBe("2026-02-28");
    expect(foundingEndDate(d("2026-03-15"), 12)?.toISOString().slice(0, 10)).toBe("2027-03-15");
    expect(foundingEndDate(d("2026-03-15"), null)).toBeNull();
  });

  it("price rises after the founding rate ends", () => {
    const plan = { monthlyPrice: 50, foundingRate: true, foundingEndsOn: d("2027-03-15"), regularPrice: 80 };
    expect(priceOn(plan, d("2027-03-14"))).toBe(50);
    expect(priceOn(plan, d("2027-03-15"))).toBe(80);
    expect(mrrByCurrency([{ ...plan, status: "active", currency: "USD" }, { ...plan, status: "ended", currency: "USD" }], d("2026-12-01"))).toEqual([{ currency: "USD", total: 50 }]);
  });

  it("monthly update usage", () => {
    const today = d("2026-12-06");
    const reqs = [{ requestedOn: d("2026-12-01") }, { requestedOn: d("2026-12-05") }, { requestedOn: d("2026-11-30") }];
    expect(monthlyUsage(reqs, 2, today)).toEqual({ used: 2, allowance: 2, atLimit: true, over: 0 });
    expect(monthlyUsage(reqs, 4, today).atLimit).toBe(false);
    expect(defaultUpdatesPerMonth("Essentials Care")).toBe(2);
    expect(defaultUpdatesPerMonth("Monthly Care plan")).toBe(4);
    expect(defaultUpdatesPerMonth("Includes 6 content updates")).toBe(6);
    expect(withinDays(d("2026-12-30"), today, 30)).toBe(true);
    expect(withinDays(d("2026-12-01"), today, 30)).toBe(false);
  });

  it("prefills plans from monthly items", () => {
    const r = prefillFromItems([
      { packageId: "p", name: "Monthly Care", description: null, billing: "monthly", unitPrice: 40, quantity: 1, offerGroup: "Founding", regularPrice: 60, regularAfterMonths: 12, rate: 1 },
      { packageId: "q", name: "Site", description: null, billing: "one_off", unitPrice: 900, quantity: 1, offerGroup: null, regularPrice: null, regularAfterMonths: null, rate: 1 },
    ], "USD");
    expect(r).toEqual([{ packageId: "p", name: "Monthly Care", currency: "USD", monthlyPrice: 40, foundingRate: true, regularAfterMonths: 12, regularPrice: 60, updatesPerMonth: 4 }]);
  });
});

describe("client setup prices", () => {
  const pre = [{ currency: "USD", monthlyPrice: 40, foundingRate: true, regularPrice: 60 }];
  it("allows the deal's prices", () => {
    expect(setupPriceBlocker(pre, pre)).toBeNull();
    expect(setupPriceBlocker([], pre)).toBeNull();
  });
  it("rejects changed prices or extra plans", () => {
    expect(setupPriceBlocker([{ ...pre[0], monthlyPrice: 30 }], pre)).toMatch(/admin/);
    expect(setupPriceBlocker([{ ...pre[0], regularPrice: 50 }], pre)).toMatch(/admin/);
    expect(setupPriceBlocker([{ ...pre[0], currency: "SLE" }], pre)).toMatch(/admin/);
    expect(setupPriceBlocker([pre[0], pre[0]], pre)).toMatch(/admin/);
    expect(setupPriceBlocker(pre, [])).toMatch(/admin/);
  });
});
