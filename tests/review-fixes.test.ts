import { describe, expect, it } from "vitest";

import { proposalAcceptedValue, wonValueOf } from "@/lib/crm/deal-value";
import { blockedReasonError, blockedReasonFor } from "@/lib/tasks/blocked";
import { resolveCurrency } from "@/lib/workspace-currency";
import { updateTaskStatusSchema } from "@/lib/zod-schemas";

describe("won value", () => {
  it("prefers the accepted value over the estimate", () => {
    expect(wonValueOf({ value: 5000, acceptedValue: 4200 })).toBe(4200);
  });
  it("falls back to the estimate, then zero", () => {
    expect(wonValueOf({ value: 5000, acceptedValue: null })).toBe(5000);
    expect(wonValueOf({ value: 5000 })).toBe(5000);
    expect(wonValueOf({ value: null, acceptedValue: null })).toBe(0);
  });
  it("keeps an accepted value of zero", () => {
    expect(wonValueOf({ value: 5000, acceptedValue: 0 })).toBe(0);
  });
  it("proposal accepted value is one-off plus one month", () => {
    expect(proposalAcceptedValue({ oneOff: 3000, monthly: 200 })).toBe(3200);
  });
});

describe("currency default", () => {
  it("uses an explicit valid currency", () => {
    expect(resolveCurrency("SLE", "USD")).toBe("SLE");
    expect(resolveCurrency("eur", "USD")).toBe("EUR");
  });
  it("falls back to the workspace default, then USD", () => {
    expect(resolveCurrency(null, "GBP")).toBe("GBP");
    expect(resolveCurrency("XYZ", "SLE")).toBe("SLE");
    expect(resolveCurrency(undefined, null)).toBe("USD");
    expect(resolveCurrency(undefined, "nope")).toBe("USD");
  });
});

describe("blocked reason", () => {
  it("is required when blocked", () => {
    expect(blockedReasonError("blocked", null)).toMatch(/why/);
    expect(blockedReasonError("blocked", "  a ")).toMatch(/why/);
    expect(blockedReasonError("blocked", "x".repeat(301))).toMatch(/under/);
    expect(blockedReasonError("blocked", "Waiting on client")).toBeNull();
  });
  it("is ignored and cleared for other statuses", () => {
    expect(blockedReasonError("todo", null)).toBeNull();
    expect(blockedReasonFor("done", "old reason")).toBeNull();
    expect(blockedReasonFor("blocked", "  Waiting  ")).toBe("Waiting");
  });
  it("status schema enforces it", () => {
    expect(updateTaskStatusSchema.safeParse({ id: "t1", status: "blocked" }).success).toBe(false);
    expect(updateTaskStatusSchema.safeParse({ id: "t1", status: "blocked", blockedReason: "No access" }).success).toBe(true);
    expect(updateTaskStatusSchema.safeParse({ id: "t1", status: "in_progress" }).success).toBe(true);
  });
});
