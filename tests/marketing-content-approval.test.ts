import { describe, expect, it } from "vitest";
import { hasExactPublicationApproval, matchesApprovedTarget } from "@/lib/marketing/content-approval";

describe("content publication approval", () => {
  const target = {
    versionId: "version-1",
    destinationAccountId: "account-1",
    scheduledAt: new Date("2026-12-30T10:00:00Z"),
  };

  it("requires an approval for the same version, account and instant", () => {
    expect(matchesApprovedTarget(null, target)).toBe(false);
    expect(matchesApprovedTarget(target, {
      ...target,
      scheduledAt: new Date("2026-12-30T11:00:00+01:00"),
    })).toBe(true);
  });

  it("requires the current revision and an affirmative decision", () => {
    const publication = { ...target, revision: 2 };
    const decision = { ...publication, approved: true };

    expect(hasExactPublicationApproval(2, decision, publication)).toBe(true);
    expect(hasExactPublicationApproval(1, decision, publication)).toBe(false);
    expect(hasExactPublicationApproval(2, { ...decision, revision: 1 }, publication)).toBe(false);
    expect(hasExactPublicationApproval(2, { ...decision, approved: false }, publication)).toBe(false);
    expect(hasExactPublicationApproval(2, null, publication)).toBe(false);
  });

  it.each([
    ["version", { versionId: "version-2" }],
    ["destination account", { destinationAccountId: "account-2" }],
    ["schedule", { scheduledAt: new Date("2026-12-30T10:01:00Z") }],
  ])("invalidates approval when the %s changes", (_, change) => {
    expect(matchesApprovedTarget(target, { ...target, ...change })).toBe(false);
  });
});
