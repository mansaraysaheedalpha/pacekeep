import { describe, expect, it } from "vitest";

import {
  bookingActivityBody,
  bookingNotificationText,
  calExternalId,
  followUpDate,
  formatMeetingTime,
  leadCompany,
  parseCalBooking,
  responseValue,
  stageAfterBooking,
} from "@/lib/inbound/cal";

const created = {
  triggerEvent: "BOOKING_CREATED",
  createdAt: "2026-12-06T10:00:00.000Z",
  payload: {
    type: "strategy-consultation",
    title: "Strategy Consultation between Tabempa and Ada Lovelace",
    startTime: "2026-12-09T14:00:00Z",
    endTime: "2026-12-09T14:30:00Z",
    uid: "bk_123",
    location: "integrations:google:meet",
    additionalNotes: "We want a new site",
    attendees: [{ name: " Ada  Lovelace ", email: "Ada@Example.com", timeZone: "Europe/London", language: { locale: "en" } }],
    responses: {
      name: { label: "Your name", value: "Ada Lovelace" },
      email: { label: "Email", value: "ada@example.com" },
      notes: { label: "Additional notes", value: "We want a new site" },
      "company-name": { label: "Company", value: "Analytical Engines Ltd" },
    },
  },
};

describe("parseCalBooking", () => {
  it("parses a realistic BOOKING_CREATED payload", () => {
    const r = parseCalBooking(created);
    expect(r.ok && "data" in r).toBe(true);
    if (!r.ok || !("data" in r)) return;
    expect(r.data).toMatchObject({
      event: "created",
      uid: "bk_123",
      name: "Ada Lovelace",
      email: "ada@example.com",
      company: "Analytical Engines Ltd",
      timeZone: "Europe/London",
      notes: "We want a new site",
      previousUid: null,
    });
    expect(r.data.startTime?.toISOString()).toBe("2026-12-09T14:00:00.000Z");
    expect(calExternalId(r.data)).toBe("bk_123:created");
  });

  it("ignores PING and unknown triggers", () => {
    expect(parseCalBooking({ triggerEvent: "PING", payload: {} })).toEqual({ ok: true, ignored: true });
    expect(parseCalBooking({ triggerEvent: "MEETING_ENDED", payload: { uid: "x" } })).toEqual({ ok: true, ignored: true });
  });

  it("requires a uid", () => {
    expect(parseCalBooking({ triggerEvent: "BOOKING_CREATED", payload: {} }).ok).toBe(false);
    expect(parseCalBooking("nope").ok).toBe(false);
  });

  it("accepts plain-string responses and organisation keys", () => {
    const r = parseCalBooking({
      triggerEvent: "BOOKING_CREATED",
      payload: { uid: "u1", responses: { name: "Bob", email: "BOB@x.io", "Your organisation": "Bobco" } },
    });
    if (!r.ok || !("data" in r)) throw new Error("expected data");
    expect(r.data).toMatchObject({ name: "Bob", email: "bob@x.io", company: "Bobco" });
  });

  it("reads reschedule and cancellation fields", () => {
    const re = parseCalBooking({ triggerEvent: "BOOKING_RESCHEDULED", payload: { uid: "new", rescheduleUid: "bk_123" } });
    if (!re.ok || !("data" in re)) throw new Error("expected data");
    expect(re.data.previousUid).toBe("bk_123");
    const re2 = parseCalBooking({ triggerEvent: "BOOKING_RESCHEDULED", payload: { uid: "new", fromReschedule: "old" } });
    if (!re2.ok || !("data" in re2)) throw new Error("expected data");
    expect(re2.data.previousUid).toBe("old");
    const c = parseCalBooking({ triggerEvent: "BOOKING_CANCELLED", payload: { uid: "bk_123", cancellationReason: "Clash" } });
    if (!c.ok || !("data" in c)) throw new Error("expected data");
    expect(c.data.event).toBe("cancelled");
    expect(bookingActivityBody(c.data)).toContain("Consultation cancelled");
    expect(bookingActivityBody(c.data)).toContain("Reason: Clash");
  });
});

describe("helpers", () => {
  it("responseValue handles objects, strings, arrays", () => {
    expect(responseValue({ value: " x " })).toBe("x");
    expect(responseValue("y")).toBe("y");
    expect(responseValue({ value: ["a", "b"] })).toBe("a, b");
    expect(responseValue(null)).toBeNull();
  });

  it("formats times in UTC plus attendee zone", () => {
    const s = formatMeetingTime(new Date("2026-12-09T14:00:00Z"), "Africa/Lagos");
    expect(s).toContain("14:00");
    expect(s).toContain("UTC");
    expect(s).toContain("15:00 Africa/Lagos");
    expect(formatMeetingTime(null, null)).toBe("an unknown time");
  });

  it("builds bodies, notification text, company fallback", () => {
    const r = parseCalBooking(created);
    if (!r.ok || !("data" in r)) throw new Error("expected data");
    expect(bookingActivityBody(r.data)).toMatch(/^Booked a strategy consultation for /);
    expect(bookingNotificationText("Analytical Engines Ltd", r.data)).toMatch(/^Analytical Engines Ltd booked a consultation for /);
    expect(leadCompany({ ...r.data, company: null })).toBe("Ada Lovelace");
  });

  it("advances only early stages", () => {
    expect(stageAfterBooking("prospect")).toBe("meeting");
    expect(stageAfterBooking("contacted")).toBe("meeting");
    expect(stageAfterBooking("proposal")).toBeNull();
    expect(stageAfterBooking("meeting")).toBeNull();
  });

  it("followUpDate strips time", () => {
    expect(followUpDate(new Date("2026-12-09T23:30:00Z"))?.toISOString()).toBe("2026-12-09T00:00:00.000Z");
  });
});
