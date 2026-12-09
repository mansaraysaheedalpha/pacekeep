import { expect, it, vi } from "vitest";
import { availableMetaPages } from "@/lib/marketing/meta/accounts";
import { listMetaPages } from "@/lib/marketing/meta/client";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/marketing/meta/client", () => ({ listMetaPages: vi.fn() }));

it("includes both classic and New Pages Experience publishing tasks for workspace admins", async () => {
  const admin = { userId: "admin", workspaceId: "workspace", role: "admin" as const };
  const page = { name: "Test Page", access_token: "test-token" };
  vi.mocked(listMetaPages).mockResolvedValue([
    { ...page, id: "1", tasks: ["CREATE_CONTENT"] },
    { ...page, id: "2", tasks: ["PROFILE_PLUS_CREATE_CONTENT"] },
    { ...page, id: "3", tasks: ["PROFILE_PLUS_ANALYZE"] },
  ]);
  expect(await availableMetaPages({ ...admin, role: "member" }, "test-token")).toEqual([]);
  expect(listMetaPages).not.toHaveBeenCalled();
  expect((await availableMetaPages(admin, "test-token")).map(({ id }) => id)).toEqual(["1", "2"]);
});
