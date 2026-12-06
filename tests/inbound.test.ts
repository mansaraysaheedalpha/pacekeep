import { describe, expect, it } from "vitest";

import {
  activityBody,
  bearerToken,
  findDuplicate,
  keyPrefix,
  notificationText,
  parseWebsiteLead,
  rateLimitHit,
} from "@/lib/inbound/logic";

const base = {
  externalId: "abc123",
  name: "  Ada   Lovelace ",
  email: " Ada@Example.COM ",
  message: "We need a website.",
};

describe("parseWebsiteLead", () => {
  it("normalises and defaults company to the name", () => {
    const r = parseWebsiteLead(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.name).toBe("Ada Lovelace");
    expect(r.data.email).toBe("ada@example.com");
    expect(r.data.company).toBe("Ada Lovelace");
    expect(r.data.topic).toBeNull();
    expect(r.data.createdAt).toBeNull();
  });
  it("uses organisation, service/topic, numeric ids and dates", () => {
    const r = parseWebsiteLead({ ...base, externalId: 42, organisation: "Acme Ltd", topic: "Hosting", createdAt: "2026-12-01T10:00:00Z", sourceUrl: "https://x/contact" });
    expect(r.ok && r.data).toMatchObject({ externalId: "42", company: "Acme Ltd", topic: "Hosting", sourceUrl: "https://x/contact" });
    const s = parseWebsiteLead({ ...base, service: "Web design", topic: "other" });
    expect(s.ok && s.data.topic).toBe("Web design");
    const bad = parseWebsiteLead({ ...base, createdAt: "nope" });
    expect(bad.ok && bad.data.createdAt).toBeNull();
  });
  it("rejects missing or invalid fields without echoing input", () => {
    expect(parseWebsiteLead({ ...base, email: "not-an-email" })).toEqual({ ok: false, error: "Invalid field: email" });
    expect(parseWebsiteLead({ ...base, message: "  " }).ok).toBe(false);
    expect(parseWebsiteLead({ ...base, externalId: "" }).ok).toBe(false);
    expect(parseWebsiteLead(null).ok).toBe(false);
  });
});

describe("bearerToken", () => {
  it("parses only Bearer headers", () => {
    expect(bearerToken("Bearer abc")).toBe("abc");
    expect(bearerToken("bearer  abc ")).toBe("abc");
    expect(bearerToken("Basic abc")).toBeNull();
    expect(bearerToken("Bearer a b")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});

describe("findDuplicate", () => {
  const leads = [
    { id: "1", company: "Acme  Ltd", email: null },
    { id: "2", company: "Other", email: "ADA@example.com" },
  ];
  it("prefers an email match", () => {
    expect(findDuplicate({ email: "ada@example.com", company: "Acme Ltd" }, leads)?.id).toBe("2");
  });
  it("falls back to case-insensitive company", () => {
    expect(findDuplicate({ email: "x@y.com", company: "acme ltd" }, leads)?.id).toBe("1");
  });
  it("returns null when new", () => {
    expect(findDuplicate({ email: "x@y.com", company: "New Co" }, leads)).toBeNull();
  });
});

describe("text helpers", () => {
  it("formats notification and activity", () => {
    expect(notificationText("Acme", "Hosting")).toBe("New website enquiry: Acme — Hosting");
    expect(notificationText("Acme", null)).toBe("New website enquiry: Acme");
    const body = activityBody({ externalId: "1", name: "Ada", email: "a@b.c", company: "Acme", topic: "Hosting", message: "Hi", createdAt: null, sourceUrl: null });
    expect(body).toContain("Organisation: Acme");
    expect(body.endsWith("Hi")).toBe(true);
    expect(keyPrefix("abcdefghij")).toBe("abcdef");
  });
});

describe("rateLimitHit", () => {
  it("allows up to the limit per window then resets", () => {
    let st = undefined as ReturnType<typeof rateLimitHit>["state"] | undefined;
    for (let i = 0; i < 3; i++) {
      const r = rateLimitHit(st, 1000, 3);
      expect(r.allowed).toBe(true);
      st = r.state;
    }
    expect(rateLimitHit(st, 1500, 3).allowed).toBe(false);
    expect(rateLimitHit(st, 61_001, 3).allowed).toBe(true);
  });
});
