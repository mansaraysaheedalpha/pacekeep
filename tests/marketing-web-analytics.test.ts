import { generateKeyPairSync, createVerify } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GA4_SCOPE, SEARCH_CONSOLE_SCOPE, buildAssertion, getAccessToken, readServiceAccount } from "@/lib/marketing/google/auth";
import {
  analyticsSettingsInput, campaignMatcher, capSearchRows, capWebRows, ga4RequestBody, parseGa4Response,
  parseSearchResponse, recentDays, safeErrorMessage, searchQueryUrl, visitsByCampaign, WEB_ROWS_PER_DAY,
} from "@/lib/marketing/web-analytics/logic";
import {
  backfillWebAnalytics, campaignVisits, importWorkspaceDays, saveWebAnalyticsSettings, testWebAnalyticsConnection,
} from "@/lib/marketing/web-analytics/service";
import { GET as cronGET } from "@/app/api/cron/web-analytics/route";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => {
  const store = { web: [] as Record<string, unknown>[], search: [] as Record<string, unknown>[] };
  const table = (key: "web" | "search") => ({
    deleteMany: vi.fn(async ({ where }: { where: { workspaceId: string; date: Date } }) => {
      store[key] = store[key].filter((r) => !(r.workspaceId === where.workspaceId && (r.date as Date).getTime() === where.date.getTime()));
    }),
    createMany: vi.fn(async ({ data }: { data: Record<string, unknown>[] }) => { store[key].push(...data); }),
    findMany: vi.fn(async () => []),
    groupBy: vi.fn(async (_args: { where: { workspaceId: string } }) => []),
  });
  const client = {
    store,
    marketingWebTrafficDay: table("web"),
    marketingSearchDay: table("search"),
    marketingWebAnalyticsSettings: { findUnique: vi.fn(), findMany: vi.fn(), upsert: vi.fn(), update: vi.fn(async () => ({})) },
    campaignLink: { findMany: vi.fn(async (_args: { where: unknown }) => []) },
    $transaction: vi.fn(),
  };
  client.$transaction.mockImplementation(async (fn: (tx: typeof client) => unknown) => fn(client));
  return client;
});
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const account = {
  client_email: "pacekeep@test-project.iam.gserviceaccount.com",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  private_key_id: "kid1",
};
const admin = { userId: "admin", workspaceId: "ws-a", role: "admin" as const };
const member = { userId: "member", workspaceId: "ws-a", role: "member" as const };

const ga4Json = (rows: [string, string, string, string, number][]) => ({
  dimensionHeaders: ["sessionSource", "sessionMedium", "sessionCampaignName", "landingPage"].map((name) => ({ name })),
  metricHeaders: ["sessions", "totalUsers", "engagedSessions", "keyEvents"].map((name) => ({ name, type: "TYPE_INTEGER" })),
  rows: rows.map(([s, m, c, p, n]) => ({
    dimensionValues: [s, m, c, p].map((value) => ({ value })),
    metricValues: [n, n, Math.floor(n / 2), 1].map((v) => ({ value: String(v) })),
  })),
  rowCount: rows.length,
});
const scJson = { rows: [{ keys: ["solar audit", "https://example.com/solar"], clicks: 4, impressions: 40, ctr: 0.1, position: 3.2 }] };

function fakeGoogle(ga4: unknown = ga4Json([["facebook", "social", "spring", "/", 10]])) {
  return vi.fn(async (url: string | URL | Request) => {
    const u = String(url);
    const body = u.includes("oauth2") ? { access_token: "ya29.secret-token", expires_in: 3600 }
      : u.includes("analyticsdata") ? ga4 : scJson;
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
}
const config = { workspaceId: "ws-a", ga4PropertyId: "123", searchConsoleSiteUrl: "sc-domain:example.com" };

beforeEach(() => {
  db.store.web = [];
  db.store.search = [];
  vi.clearAllMocks();
});

describe("service account JWT", () => {
  it("builds an RS256 assertion Google accepts and that verifies with the public key", () => {
    const jwt = buildAssertion(account, [GA4_SCOPE, SEARCH_CONSOLE_SCOPE], 1_700_000_000);
    const [h, c, sig] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT", kid: "kid1" });
    expect(JSON.parse(Buffer.from(c, "base64url").toString())).toEqual({
      iss: account.client_email, scope: `${GA4_SCOPE} ${SEARCH_CONSOLE_SCOPE}`,
      aud: "https://oauth2.googleapis.com/token", iat: 1_700_000_000, exp: 1_700_003_600,
    });
    expect(jwt).not.toContain("=");
    expect(createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(sig, "base64url"))).toBe(true);
  });

  it("exchanges the assertion with the jwt-bearer grant", async () => {
    const fetcher = fakeGoogle();
    expect(await getAccessToken(account, [GA4_SCOPE], fetcher)).toBe("ya29.secret-token");
    const [url, init] = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe("https://oauth2.googleapis.com/token");
    const form = new URLSearchParams(String(init.body));
    expect(form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("reads the env JSON and rejects malformed keys", () => {
    expect(readServiceAccount(JSON.stringify(account))?.client_email).toBe(account.client_email);
    expect(readServiceAccount("")).toBeNull();
    expect(readServiceAccount("{not json")).toBeNull();
    expect(readServiceAccount(JSON.stringify({ client_email: "x@y.z" }))).toBeNull();
  });
});

describe("response parsing", () => {
  it("parses GA4 rows by header order and coerces string metrics", () => {
    const [row] = parseGa4Response(ga4Json([["google", "organic", "(not set)", "/services", 7]]));
    expect(row).toEqual({ sessionSource: "google", sessionMedium: "organic", sessionCampaignName: "(not set)", landingPage: "/services", sessions: 7, totalUsers: 7, engagedSessions: 3, keyEvents: 1 });
    expect(parseGa4Response({})).toEqual([]);
  });

  it("rejects malformed GA4 and Search Console responses", () => {
    expect(() => parseGa4Response({ rows: "nope" })).toThrow();
    expect(() => parseGa4Response({ ...ga4Json([]), metricHeaders: [{ name: "sessions" }] })).toThrow(/unexpected columns/);
    expect(() => parseSearchResponse({ rows: [{ keys: ["only-one"], clicks: 1, impressions: 1, ctr: 1 }] })).toThrow();
    expect(() => parseSearchResponse({ rows: [{ keys: ["a", "b"], clicks: -1, impressions: 1, ctr: 1 }] })).toThrow();
  });

  it("parses Search Console rows", () => {
    expect(parseSearchResponse(scJson)).toEqual([{ query: "solar audit", page: "https://example.com/solar", clicks: 4, impressions: 40, ctr: 0.1, position: 3.2 }]);
  });

  it("encodes the Search Console property in the URL", () => {
    expect(searchQueryUrl("sc-domain:example.com")).toBe("https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.com/searchAnalytics/query");
    expect(searchQueryUrl("https://www.example.com/")).toContain("https%3A%2F%2Fwww.example.com%2F");
  });
});

describe("row cap", () => {
  it("keeps the busiest rows up to the per-day cap", () => {
    const rows = Array.from({ length: WEB_ROWS_PER_DAY + 50 }, (_, i) => ({
      sessionSource: `s${i}`, sessionMedium: "m", sessionCampaignName: "c", landingPage: "/", sessions: i, totalUsers: i, engagedSessions: 0, keyEvents: 0,
    }));
    const capped = capWebRows(rows);
    expect(capped).toHaveLength(WEB_ROWS_PER_DAY);
    expect(capped[0].sessions).toBe(WEB_ROWS_PER_DAY + 49);
    expect(capSearchRows([{ query: "a", page: "p", clicks: 1, impressions: 1, ctr: 1, position: 1 }, { query: "b", page: "p", clicks: 5, impressions: 1, ctr: 1, position: 1 }], 1)[0].query).toBe("b");
    expect(ga4RequestBody("2026-12-01").limit).toBe(String(WEB_ROWS_PER_DAY));
  });
});

describe("settings validation", () => {
  it("accepts digits, sc-domain and https prefixes ending in /", () => {
    expect(analyticsSettingsInput.parse({ ga4PropertyId: " properties/123456 ", searchConsoleSiteUrl: "sc-domain:tabempa.com" }))
      .toEqual({ ga4PropertyId: "123456", searchConsoleSiteUrl: "sc-domain:tabempa.com" });
    expect(analyticsSettingsInput.safeParse({ ga4PropertyId: "", searchConsoleSiteUrl: "https://www.tabempa.com/" }).success).toBe(true);
    for (const bad of [{ ga4PropertyId: "G-ABC123", searchConsoleSiteUrl: "" }, { ga4PropertyId: "", searchConsoleSiteUrl: "https://www.tabempa.com" },
      { ga4PropertyId: "", searchConsoleSiteUrl: "http://tabempa.com/" }, { ga4PropertyId: "", searchConsoleSiteUrl: "sc-domain:" }]) {
      expect(analyticsSettingsInput.safeParse(bad).success).toBe(false);
    }
  });
});

describe("campaign matching", () => {
  const links = [
    { campaignId: "spring", utmSource: "facebook", utmMedium: "social", utmCampaign: "spring-sale" },
    { campaignId: "spring", utmSource: "linkedin", utmMedium: "social", utmCampaign: "spring-sale" },
    { campaignId: "a", utmSource: "x", utmMedium: "email", utmCampaign: "shared" },
    { campaignId: "b", utmSource: "y", utmMedium: "email", utmCampaign: "shared" },
  ];
  it("matches exact UTM triples case-insensitively, then unique campaign names", () => {
    const match = campaignMatcher(links);
    expect(match({ sessionCampaignName: "Spring-Sale", sessionSource: "Facebook", sessionMedium: "SOCIAL" })).toBe("spring");
    expect(match({ sessionCampaignName: "spring-sale", sessionSource: "m.facebook.com", sessionMedium: "referral" })).toBe("spring");
    expect(match({ sessionCampaignName: "shared", sessionSource: "y", sessionMedium: "email" })).toBe("b");
    expect(match({ sessionCampaignName: "shared", sessionSource: "z", sessionMedium: "email" })).toBeNull();
    expect(match({ sessionCampaignName: "(not set)", sessionSource: "google", sessionMedium: "organic" })).toBeNull();
  });
  it("sums visits per campaign with Unattributed as null", () => {
    const v = visitsByCampaign([
      { sessionCampaignName: "spring-sale", sessionSource: "facebook", sessionMedium: "social", sessions: 5 },
      { sessionCampaignName: "(direct)", sessionSource: "(direct)", sessionMedium: "(none)", sessions: 3 },
    ], links);
    expect([v.total, v.forCampaign("spring"), v.forCampaign(null), v.forCampaign("a")]).toEqual([8, 5, 3, 0]);
  });
});

describe("import service", () => {
  it("replaces a day's rows when the same day is imported again", async () => {
    const days = ["2026-12-10"];
    await importWorkspaceDays(config, days, { account, fetcher: fakeGoogle(ga4Json([["facebook", "social", "spring", "/", 10], ["google", "organic", "(not set)", "/", 4]])) });
    expect(db.store.web).toHaveLength(2);
    const result = await importWorkspaceDays(config, days, { account, fetcher: fakeGoogle(ga4Json([["facebook", "social", "spring", "/", 12]])) });
    expect(result.ok).toBe(true);
    expect(db.store.web).toHaveLength(1);
    expect(db.store.web[0]).toMatchObject({ workspaceId: "ws-a", sessions: 12 });
    expect(db.store.search).toHaveLength(1);
    expect(db.marketingWebAnalyticsSettings.update).toHaveBeenLastCalledWith({ where: { workspaceId: "ws-a" }, data: { lastSyncAt: expect.any(Date), lastSyncError: null } });
  });

  it("only touches the importing workspace's rows", async () => {
    db.store.web.push({ workspaceId: "ws-b", date: new Date("2026-12-10T00:00:00Z"), sessions: 99 });
    await importWorkspaceDays(config, ["2026-12-10"], { account, fetcher: fakeGoogle() });
    expect(db.store.web.filter((r) => r.workspaceId === "ws-b")).toHaveLength(1);
    for (const call of db.marketingWebTrafficDay.deleteMany.mock.calls) expect(call[0].where.workspaceId).toBe("ws-a");
  });

  it("records a safe error and never stores the token", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => String(url).includes("oauth2")
      ? new Response(JSON.stringify({ access_token: "ya29.secret-token" }))
      : new Response(JSON.stringify({ error: { message: "User does not have sufficient permissions" } }), { status: 403 })) as unknown as typeof fetch;
    const result = await importWorkspaceDays(config, ["2026-12-10"], { account, fetcher });
    expect(result).toEqual({ ok: false, error: "GA4: Google answered 403: User does not have sufficient permissions" });
    const saved = JSON.stringify(db.marketingWebAnalyticsSettings.update.mock.calls);
    expect(saved).not.toContain("ya29");
    expect(saved).not.toContain("PRIVATE KEY");
    expect(safeErrorMessage(new Error("bad ya29.abc-def token"))).toBe("bad [redacted] token");
  });

  it("reports a missing service account", async () => {
    const result = await importWorkspaceDays(config, ["2026-12-10"], { account: null });
    expect(result.ok).toBe(false);
  });

  it("scopes campaign visit reads to the workspace", async () => {
    await campaignVisits("ws-a", null);
    expect(db.marketingWebTrafficDay.groupBy.mock.calls[0]![0].where.workspaceId).toBe("ws-a");
    expect(db.campaignLink.findMany.mock.calls[0]![0].where).toEqual({ workspaceId: "ws-a", campaign: { workspaceId: "ws-a" } });
  });

  it("computes the last complete UTC days", () => {
    expect(recentDays(3, new Date("2026-12-13T04:00:00Z"))).toEqual(["2026-12-10", "2026-12-11", "2026-12-12"]);
  });
});

describe("admin-only settings", () => {
  it("lets only the admin save, test or backfill", async () => {
    const input = { ga4PropertyId: "123", searchConsoleSiteUrl: "sc-domain:example.com" };
    for (const result of [await saveWebAnalyticsSettings(member, input), await testWebAnalyticsConnection(member, { account }), await backfillWebAnalytics(member, { account })]) {
      expect(result.ok).toBe(false);
    }
    expect(db.marketingWebAnalyticsSettings.upsert).not.toHaveBeenCalled();
    expect((await saveWebAnalyticsSettings(admin, input)).ok).toBe(true);
    expect(db.marketingWebAnalyticsSettings.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId: "ws-a" } }));
    expect((await saveWebAnalyticsSettings(admin, { ...input, ga4PropertyId: "abc" })).ok).toBe(false);
  });

  it("tests the connection for the admin's own workspace", async () => {
    db.marketingWebAnalyticsSettings.findUnique.mockResolvedValue(config);
    const result = await testWebAnalyticsConnection(admin, { account, fetcher: fakeGoogle() });
    expect(result).toEqual({ ok: true, data: ["GA4: connected.", "Search Console: connected."] });
    expect(db.marketingWebAnalyticsSettings.findUnique).toHaveBeenCalledWith({ where: { workspaceId: "ws-a" } });
  });
});

describe("cron auth", () => {
  const original = process.env.CRON_SECRET;
  afterEach(() => { process.env.CRON_SECRET = original; });
  const call = (auth?: string) => cronGET(new NextRequest("https://x/api/cron/web-analytics", { headers: auth ? { authorization: auth } : {} }));

  it("fails closed without CRON_SECRET and rejects wrong secrets", async () => {
    delete process.env.CRON_SECRET;
    expect((await call("Bearer anything")).status).toBe(401);
    process.env.CRON_SECRET = "s3cret";
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect(db.marketingWebAnalyticsSettings.findMany).not.toHaveBeenCalled();
  });

  it("runs the import for configured workspaces with the right secret", async () => {
    process.env.CRON_SECRET = "s3cret";
    db.marketingWebAnalyticsSettings.findMany.mockResolvedValue([]);
    const response = await call("Bearer s3cret");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, workspaces: 0 });
  });
});
