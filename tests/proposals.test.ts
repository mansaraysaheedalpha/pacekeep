import { describe, expect, it } from "vitest";

import {
  canApproveDiscount,
  canManageProposal,
  canTransition,
  checkPrice,
  copyPackageToItem,
  nextVersion,
  offerUsage,
  proposalTotals,
  sendBlocker,
  stageAfter,
  type PackageLike,
} from "@/lib/proposals/logic";

const pkg: PackageLike = {
  id: "pkg1",
  name: "Digital Foundation",
  description: "Website, domain, WhatsApp",
  price: 1500,
  unit: "one-off",
  currency: "USD",
  billing: "one_off",
  priceIsFrom: false,
  offerGroup: "Founding – Full",
  regularPrice: null,
  regularAfterMonths: null,
};

describe("price copying", () => {
  it("copies the package price into the item in the same currency", () => {
    const item = copyPackageToItem(pkg, "USD", null);
    expect(item.unitPrice).toBe(1500);
    expect(item.listPrice).toBe(1500);
    expect(item.rate).toBe(1);
    expect(item.offerGroup).toBe("Founding – Full");
  });

  it("converts with the exchange rate for another currency", () => {
    const item = copyPackageToItem(pkg, "SLE", 24.5);
    expect(item.unitPrice).toBe(36750);
    expect(item.listPrice).toBe(1500);
    expect(item.packageCurrency).toBe("USD");
  });

  it("requires a rate when currencies differ", () => {
    expect(() => copyPackageToItem(pkg, "SLE", null)).toThrow(/exchange rate/);
  });

  it("is a copy: changing the package later doesn't change the item", () => {
    const p = { ...pkg };
    const item = copyPackageToItem(p, "USD", null);
    p.price = 2000;
    expect(item.unitPrice).toBe(1500);
  });
});

describe("price changes", () => {
  const fixed = { listPrice: 1500, rate: 1, priceIsFrom: false };
  const from = { ...fixed, priceIsFrom: true };

  it("package price needs nothing", () => {
    expect(checkPrice(fixed, 1500, null)).toEqual({ ok: true, approval: "none", reasonRequired: false });
  });
  it("fixed prices can't be raised", () => {
    expect(checkPrice(fixed, 1600, "bigger site").ok).toBe(false);
  });
  it("from prices can be raised with a reason", () => {
    expect(checkPrice(from, 1800, null).ok).toBe(false);
    expect(checkPrice(from, 1800, "12 pages")).toEqual({ ok: true, approval: "none", reasonRequired: true });
  });
  it("a discount needs a reason and admin approval", () => {
    expect(checkPrice(fixed, 900, null).ok).toBe(false);
    expect(checkPrice(fixed, 900, "Founding partner")).toEqual({ ok: true, approval: "pending", reasonRequired: true });
  });
  it("compares against the converted price", () => {
    expect(checkPrice({ listPrice: 100, rate: 24, priceIsFrom: false }, 2400, null)).toMatchObject({ ok: true, approval: "none" });
    expect(checkPrice({ listPrice: 100, rate: 24, priceIsFrom: false }, 2300, "x y z")).toMatchObject({ approval: "pending" });
  });
  it("rejects negative and fractional prices", () => {
    expect(checkPrice(fixed, -1, "abc").ok).toBe(false);
    expect(checkPrice(fixed, 10.5, "abc").ok).toBe(false);
  });
});

describe("totals", () => {
  it("keeps one-off and monthly separate and multiplies quantity", () => {
    expect(
      proposalTotals([
        { billing: "one_off", quantity: 1, unitPrice: 900 },
        { billing: "monthly", quantity: 1, unitPrice: 75 },
        { billing: "one_off", quantity: 2, unitPrice: 50 },
      ]),
    ).toEqual({ oneOff: 1000, monthly: 75 });
  });
  it("is zero when empty", () => {
    expect(proposalTotals([])).toEqual({ oneOff: 0, monthly: 0 });
  });
});

describe("versioning and status", () => {
  it("next version follows the highest", () => {
    expect(nextVersion([])).toBe(1);
    expect(nextVersion([1, 3, 2])).toBe(4);
  });
  it("only allows valid transitions", () => {
    expect(canTransition("draft", "sent")).toBe(true);
    expect(canTransition("draft", "accepted")).toBe(false);
    expect(canTransition("sent", "accepted")).toBe(true);
    expect(canTransition("accepted", "sent")).toBe(false);
    expect(canTransition("declined", "accepted")).toBe(false);
  });
  it("blocks sending with no items or pending approvals", () => {
    expect(sendBlocker([])).toMatch(/at least one/);
    expect(sendBlocker([{ approval: "pending" }])).toMatch(/approval/);
    expect(sendBlocker([{ approval: "rejected" }])).toMatch(/rejected/);
    expect(sendBlocker([{ approval: "approved" }, { approval: "none" }])).toBeNull();
  });
});

describe("stage automation", () => {
  it("sent moves earlier stages to proposal", () => {
    expect(stageAfter("sent", "prospect")).toBe("proposal");
    expect(stageAfter("sent", "meeting")).toBe("proposal");
    expect(stageAfter("sent", "proposal")).toBeNull();
    expect(stageAfter("sent", "negotiation")).toBeNull();
  });
  it("accepted moves to negotiation", () => {
    expect(stageAfter("accepted", "proposal")).toBe("negotiation");
    expect(stageAfter("accepted", "negotiation")).toBeNull();
  });
  it("never touches closed leads", () => {
    expect(stageAfter("sent", "won")).toBeNull();
    expect(stageAfter("accepted", "lost")).toBeNull();
  });
});

describe("permissions", () => {
  const admin = { userId: "a", role: "admin" };
  const officer = { userId: "o", role: "member" };
  it("creator, lead owner or admin can manage", () => {
    expect(canManageProposal(officer, { createdBy: "o" }, { ownerId: "x" })).toBe(true);
    expect(canManageProposal(officer, { createdBy: "x" }, { ownerId: "o" })).toBe(true);
    expect(canManageProposal(officer, { createdBy: "x" }, { ownerId: "y" })).toBe(false);
    expect(canManageProposal(admin, { createdBy: "x" }, { ownerId: "y" })).toBe(true);
  });
  it("only admins approve discounts, not their own unless sole admin", () => {
    expect(canApproveDiscount(officer, { createdBy: "x" }, 2)).toBe(false);
    expect(canApproveDiscount(admin, { createdBy: "x" }, 2)).toBe(true);
    expect(canApproveDiscount(admin, { createdBy: "a" }, 2)).toBe(false);
    expect(canApproveDiscount(admin, { createdBy: "a" }, 1)).toBe(true);
  });
});

describe("limited-offer slots", () => {
  const packages = [
    { offerGroup: "Full", offerLimit: 5 },
    { offerGroup: "Full", offerLimit: 5 },
    { offerGroup: "Essentials", offerLimit: 5 },
    { offerGroup: null, offerLimit: null },
  ];
  it("counts one slot per accepted proposal per group", () => {
    const items = [
      { proposalId: "p1", offerGroup: "Full" },
      { proposalId: "p1", offerGroup: "Full" },
      { proposalId: "p2", offerGroup: "Full" },
      { proposalId: "p3", offerGroup: "Essentials" },
      { proposalId: "p4", offerGroup: null },
    ];
    expect(offerUsage(packages, items)).toEqual([
      { group: "Full", limit: 5, used: 2, left: 3 },
      { group: "Essentials", limit: 5, used: 1, left: 4 },
    ]);
  });
  it("never goes below zero and can exclude a proposal", () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ proposalId: `p${i}`, offerGroup: "Essentials" }));
    expect(offerUsage(packages, items).find((g) => g.group === "Essentials")).toMatchObject({ used: 7, left: 0 });
    expect(offerUsage(packages, items, "p0").find((g) => g.group === "Essentials")).toMatchObject({ used: 6 });
  });
});

import { offerNote, shareState } from "@/lib/proposals/logic";

describe("shareState", () => {
  const base = { status: "sent", shareEnabled: true, shareToken: "abcdefghijklmnopqrstuvwx", validUntil: new Date("2026-12-10") };
  it("is ok while sent and valid", () => expect(shareState(base, new Date("2026-12-10T20:00:00Z"))).toBe("ok"));
  it("expires after the valid-until day", () => expect(shareState(base, new Date("2026-12-11T00:00:01Z"))).toBe("expired"));
  it("is off when disabled or no token", () => {
    expect(shareState({ ...base, shareEnabled: false })).toBe("off");
    expect(shareState({ ...base, shareToken: null })).toBe("off");
  });
  it("accepted stays visible; declined and drafts don't", () => {
    expect(shareState({ ...base, status: "accepted" }, new Date("2027-06-01"))).toBe("ok");
    expect(shareState({ ...base, status: "declined" })).toBe("unavailable");
    expect(shareState({ ...base, status: "draft" })).toBe("unavailable");
  });
});

describe("offerNote", () => {
  it("describes the regular price after the offer", () => {
    expect(offerNote({ offerGroup: "Founding", regularPrice: 120, regularAfterMonths: 12, billing: "monthly", rate: 1 }, "USD")).toBe("Founding rate; USD 120/month after 12 months");
    expect(offerNote({ offerGroup: null, regularPrice: 120, regularAfterMonths: 12, billing: "monthly", rate: 1 }, "USD")).toBeNull();
  });
});
