import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bearerTokenMatches, draftDiffersFromSnapshot, isValidCtaHref, isValidSlug, landingCommand, sectionsFromForm,
} from "@/lib/marketing/landing/logic";
import { getPublishedLandingPage, runLandingCommand } from "@/lib/marketing/landing/service";
import { GET } from "@/app/api/public/landing-pages/[slug]/route";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  landingPage: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
  landingPageSection: { deleteMany: vi.fn() },
  landingPagePublishedSection: { deleteMany: vi.fn() },
  campaign: { findFirst: vi.fn() },
  campaignLink: { findFirst: vi.fn() },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

const admin = { userId: "admin", workspaceId: "ws-a", role: "admin" as const };
const member = { userId: "member", workspaceId: "ws-a", role: "member" as const };
const draft = {
  id: "lp1", workspaceId: "ws-a", campaignId: "camp", slug: "solar-audit", title: "Solar audit",
  description: "Book an audit", headline: "Cut your power bill", intro: "Hello", ctaLabel: "Contact us", ctaHref: "/contact",
  sections: [{ position: 0, heading: "Why", body: "Because" }],
};
const saveInput = {
  kind: "save", pageId: "", campaignId: "", slug: "solar-audit", title: "Solar audit", description: "Book",
  headline: "Cut bills", intro: "", ctaLabel: "", ctaHref: "", sections: [],
};

describe("landing page rules", () => {
  it("validates slugs per the contract", () => {
    expect(isValidSlug("solar-audit")).toBe(true);
    expect(isValidSlug("a1-b2-c3")).toBe(true);
    for (const bad of ["", "Solar", "solar--audit", "-solar", "solar-", "solar_audit", "solar/audit", "a".repeat(81)]) {
      expect(isValidSlug(bad)).toBe(false);
    }
    expect(isValidSlug("a".repeat(80))).toBe(true);
  });

  it("accepts only site-relative CTA paths", () => {
    expect(isValidCtaHref("/contact")).toBe(true);
    expect(isValidCtaHref("/services/solar?ref=lp#form")).toBe(true);
    for (const bad of ["", "contact", "//evil.com", "/a//b", "https://evil.com", "/\\evil.com", "/a b", "/" + "a".repeat(200)]) {
      expect(isValidCtaHref(bad)).toBe(false);
    }
  });

  it("defaults the CTA and enforces field limits and 8 sections", () => {
    const parsed = landingCommand.parse(saveInput);
    expect(parsed).toMatchObject({ ctaHref: "/contact", ctaLabel: "Contact us" });
    expect(landingCommand.safeParse({ ...saveInput, title: "x".repeat(71) }).success).toBe(false);
    expect(landingCommand.safeParse({ ...saveInput, ctaHref: "//evil.com" }).success).toBe(false);
    const nine = Array.from({ length: 9 }, () => ({ heading: "H", body: "B" }));
    expect(landingCommand.safeParse({ ...saveInput, sections: nine }).success).toBe(false);
    expect(landingCommand.safeParse({ ...saveInput, sections: nine.slice(0, 8) }).success).toBe(true);
  });

  it("drops blank section rows from the form", () => {
    expect(sectionsFromForm(["A", "", "C"], ["a", " ", "c"])).toEqual([{ heading: "A", body: "a" }, { heading: "C", body: "c" }]);
  });

  it("checks the bearer token in constant time", () => {
    expect(bearerTokenMatches("Bearer secret-token", "secret-token")).toBe(true);
    expect(bearerTokenMatches("Bearer secret-tokem", "secret-token")).toBe(false);
    expect(bearerTokenMatches("Bearer short", "secret-token")).toBe(false);
    expect(bearerTokenMatches("secret-token", "secret-token")).toBe(false);
    expect(bearerTokenMatches(null, "secret-token")).toBe(false);
    expect(bearerTokenMatches("Bearer x", undefined)).toBe(false);
  });

  it("flags drafts that differ from the published snapshot", () => {
    const snapshot = {
      publishedSlug: "solar-audit", publishedTitle: "Solar audit", publishedDescription: "Book an audit",
      publishedHeadline: "Cut your power bill", publishedIntro: "Hello", publishedCtaLabel: "Contact us",
      publishedCtaHref: "/contact", publishedCampaignId: "camp", publishedAt: new Date(),
      publishedSections: [{ position: 0, heading: "Why", body: "Because" }],
    };
    expect(draftDiffersFromSnapshot(draft, snapshot)).toBe(false);
    expect(draftDiffersFromSnapshot({ ...draft, headline: "New" }, snapshot)).toBe(true);
    expect(draftDiffersFromSnapshot({ ...draft, sections: [] }, snapshot)).toBe(true);
    expect(draftDiffersFromSnapshot(draft, { ...snapshot, publishedAt: null })).toBe(false);
  });
});

describe("landing page commands", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation((work) => work(db));
  });

  it("lets only the admin publish and unpublish", async () => {
    for (const kind of ["publish", "unpublish"]) {
      expect(await runLandingCommand(member, { kind, pageId: "lp1" })).toMatchObject({ ok: false });
    }
    expect(db.landingPage.update).not.toHaveBeenCalled();
    db.landingPage.findFirst.mockResolvedValue(draft);
    db.campaignLink.findFirst.mockResolvedValue({ code: "abc123" });
    expect(await runLandingCommand(admin, { kind: "publish", pageId: "lp1" })).toEqual({ ok: true, data: null });
    expect(db.landingPage.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "lp1", workspaceId: "ws-a" } }));
    expect(db.landingPage.update).toHaveBeenCalledWith({
      where: { id: "lp1", workspaceId: "ws-a" },
      data: expect.objectContaining({
        publishedSlug: "solar-audit", publishedHeadline: "Cut your power bill", publishedCampaignCode: "abc123",
        publishedBy: "admin", publishedSections: { create: [{ position: 0, heading: "Why", body: "Because" }] },
      }),
    });
  });

  it("refuses to publish a campaign page without a tracked link", async () => {
    db.landingPage.findFirst.mockResolvedValue(draft);
    db.campaignLink.findFirst.mockResolvedValue(null);
    expect(await runLandingCommand(admin, { kind: "publish", pageId: "lp1" })).toMatchObject({ ok: false });
    expect(db.landingPage.update).not.toHaveBeenCalled();
  });

  it("scopes member edits to their own pages and never touches the snapshot", async () => {
    db.landingPage.findFirst.mockResolvedValue({ id: "lp1" });
    expect(await runLandingCommand(member, { ...saveInput, pageId: "lp1", headline: "Edited" })).toMatchObject({ ok: true });
    expect(db.landingPage.findFirst).toHaveBeenCalledWith({ where: { workspaceId: "ws-a", authorId: "member", id: "lp1" }, select: { id: true } });
    const data = db.landingPage.update.mock.calls[0][0].data;
    expect(data.headline).toBe("Edited");
    expect(Object.keys(data).filter((key) => key.startsWith("published"))).toEqual([]);
    expect(db.landingPagePublishedSection.deleteMany).not.toHaveBeenCalled();
  });

  it("passes only database columns when creating and updating drafts", async () => {
    const columns = ["slug", "title", "description", "headline", "intro", "ctaLabel", "ctaHref",
      "workspaceId", "campaignId", "authorId", "sections"];
    expect(await runLandingCommand(admin, saveInput)).toMatchObject({ ok: true });
    const created = db.landingPage.create.mock.calls[0][0].data;
    expect(Object.keys(created).filter((key) => !columns.includes(key))).toEqual([]);
    db.landingPage.findFirst.mockResolvedValue({ id: "lp1" });
    expect(await runLandingCommand(admin, { ...saveInput, pageId: "lp1" })).toMatchObject({ ok: true });
    const updated = db.landingPage.update.mock.calls[0][0].data;
    expect(Object.keys(updated).filter((key) => !columns.includes(key))).toEqual([]);
  });

  it("rejects a campaign from another workspace", async () => {
    db.campaign.findFirst.mockResolvedValue(null);
    expect(await runLandingCommand(admin, { ...saveInput, campaignId: "other" })).toMatchObject({ ok: false });
    expect(db.campaign.findFirst).toHaveBeenCalledWith({ where: { id: "other", workspaceId: "ws-a" }, select: { id: true } });
    expect(db.landingPage.create).not.toHaveBeenCalled();
  });

  it("requires confirmation to delete and keeps members off published pages", async () => {
    expect(await runLandingCommand(member, { kind: "delete", pageId: "lp1" })).toMatchObject({ ok: false });
    db.landingPage.deleteMany.mockResolvedValue({ count: 1 });
    await runLandingCommand(member, { kind: "delete", pageId: "lp1", confirm: "yes" });
    expect(db.landingPage.deleteMany).toHaveBeenCalledWith({ where: { workspaceId: "ws-a", authorId: "member", id: "lp1", publishedAt: null } });
  });
});

describe("public landing page API", () => {
  const published = {
    publishedSlug: "solar-audit", publishedTitle: "Solar audit", publishedDescription: "Book an audit",
    publishedHeadline: "Published headline", publishedIntro: "Hello", publishedCtaLabel: "Contact us",
    publishedCtaHref: "/contact", publishedCampaignId: "camp", publishedCampaignCode: "abc123",
    publishedAt: new Date("2026-12-09T10:00:00Z"),
    publishedSections: [{ position: 0, heading: "Why", body: "Because" }],
    // The draft has moved on since publishing; the API must ignore it.
    headline: "Unpublished draft headline", sections: [],
  };
  const call = (slug: string, auth = "Bearer test-token") =>
    GET(new Request(`https://x/api/public/landing-pages/${slug}`, { headers: auth ? { authorization: auth } : {} }), { params: Promise.resolve({ slug }) });

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("LANDING_PAGES_API_TOKEN", "test-token");
    vi.stubEnv("LANDING_PAGES_WORKSPACE_ID", "ws-a");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("returns the published snapshot, not later draft edits", async () => {
    db.landingPage.findFirst.mockResolvedValue(published);
    const response = await call("solar-audit");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(await response.json()).toEqual({
      slug: "solar-audit", title: "Solar audit", description: "Book an audit", headline: "Published headline",
      intro: "Hello", sections: [{ heading: "Why", body: "Because" }], cta: { label: "Contact us", href: "/contact" },
      campaignCode: "abc123", publishedAt: "2026-12-09T10:00:00.000Z",
    });
    expect(db.landingPage.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { workspaceId: "ws-a", publishedSlug: "solar-audit", publishedAt: { not: null } },
    }));
  });

  it("returns 401 for a missing or wrong token", async () => {
    for (const auth of ["", "Bearer wrong", "test-token"]) {
      const response = await call("solar-audit", auth);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "unauthorized" });
    }
    expect(db.landingPage.findFirst).not.toHaveBeenCalled();
  });

  it("returns 404 for drafts, other workspaces and bad slugs", async () => {
    db.landingPage.findFirst.mockResolvedValue(null); // draft-only or another workspace's page
    expect((await call("draft-page")).status).toBe(404);
    for (const slug of ["Bad_Slug", "a".repeat(81), "x--y"]) {
      const response = await call(slug);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "not_found" });
    }
    expect(db.landingPage.findFirst).toHaveBeenCalledTimes(1);
    expect(await getPublishedLandingPage("ws-b", "solar-audit")).toBeNull();
    expect(db.landingPage.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ workspaceId: "ws-b" }),
    }));
  });

  it("returns 404 when either env var is unset", async () => {
    vi.stubEnv("LANDING_PAGES_WORKSPACE_ID", "");
    expect((await call("solar-audit")).status).toBe(404);
    vi.stubEnv("LANDING_PAGES_WORKSPACE_ID", "ws-a");
    vi.stubEnv("LANDING_PAGES_API_TOKEN", "");
    expect((await call("solar-audit")).status).toBe(404);
    expect(db.landingPage.findFirst).not.toHaveBeenCalled();
  });
});
