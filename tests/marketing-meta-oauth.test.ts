import { afterEach, describe, expect, it, vi } from "vitest";
import { openMetaCredential, sealMetaCredential } from "@/lib/marketing/meta/credentials";
import { protectMetaFlow, readMetaFlow } from "@/lib/marketing/meta/oauth";

vi.mock("server-only", () => ({}));

const admin = { userId: "admin", workspaceId: "workspace-a", role: "admin" as const };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Meta OAuth and credentials", () => {
  it("binds the callback state to the initiating user, workspace and purpose", () => {
    vi.stubEnv("META_TOKEN_ENCRYPTION_KEY", "aa".repeat(32));
    const state = protectMetaFlow(admin, "state", "nonce");
    expect(readMetaFlow(admin, "state", state)).toBe("nonce");
    expect(readMetaFlow({ ...admin, role: "member" }, "state", state)).toBeNull();
    expect(readMetaFlow({ ...admin, workspaceId: "workspace-b" }, "state", state)).toBeNull();
    expect(readMetaFlow({ ...admin, userId: "other-user" }, "state", state)).toBeNull();
    expect(readMetaFlow(admin, "grant", state)).toBeNull();
  });

  it("expires account selection grants after ten minutes", () => {
    vi.stubEnv("META_TOKEN_ENCRYPTION_KEY", "aa".repeat(32));
    vi.useFakeTimers();
    const now = new Date("2026-12-08T12:00:00Z");
    vi.setSystemTime(now);
    const grant = protectMetaFlow(admin, "grant", "short-lived-grant");
    vi.setSystemTime(now.getTime() + 600_000);
    expect(readMetaFlow(admin, "grant", grant)).toBeNull();
  });

  it("rejects a stored token used with a different account context", () => {
    vi.stubEnv("META_TOKEN_ENCRYPTION_KEY", "aa".repeat(32));
    const ciphertext = sealMetaCredential("page-token", "workspace-a/facebook/page");
    expect(openMetaCredential(ciphertext, "workspace-a/facebook/page")).toBe("page-token");
    expect(() => openMetaCredential(ciphertext, "workspace-b/facebook/page")).toThrow();
  });
});
