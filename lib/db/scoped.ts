import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

// Models that carry a workspace_id and therefore must be filtered by workspace.
// Update this list as the schema grows.
const TENANT_MODELS = new Set<string>([
  "WorkspaceMember",
  "WorkspaceJoinCode",
  "Plan",
  "Target",
  "TargetActivity",
  "Notification",
  // v2 restructure (RESTRUCTURE.md) — teams group workspace members,
  // tasks are the leaf execution unit. All carry workspace_id; tombstone
  // tracking for team/task hard-deletes will follow in a later migration.
  "Team",
  "TeamMember",
  "Task",
  "TaskActivity",
]);

// scopedDb returns a Prisma client whose reads and writes are automatically
// filtered by workspace_id, so callers cannot accidentally leak across tenants.
//
// Rule: server actions, route handlers, and pages MUST go through scopedDb
// for any model in TENANT_MODELS. The raw `prisma` import is reserved for:
//   - user/workspace lookups during auth (no workspace context yet)
//   - admin/migration tooling
export function scopedDb(workspaceId: string) {
  if (!workspaceId) {
    throw new Error("scopedDb: workspaceId is required");
  }

  return prisma.$extends({
    name: `tenant:${workspaceId}`,
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!model || !TENANT_MODELS.has(model)) {
            return query(args);
          }

          const a = (args ?? {}) as Record<string, unknown>;

          switch (operation) {
            case "findUnique":
            case "findUniqueOrThrow":
            case "findFirst":
            case "findFirstOrThrow":
            case "findMany":
            case "count":
            case "aggregate":
            case "groupBy":
            case "updateMany":
            case "deleteMany": {
              const where = (a.where as Record<string, unknown> | undefined) ?? {};
              a.where = { ...where, workspaceId };
              break;
            }
            case "update":
            case "delete": {
              const where = (a.where as Record<string, unknown> | undefined) ?? {};
              a.where = { ...where, workspaceId };
              break;
            }
            case "create": {
              const data = (a.data as Record<string, unknown> | undefined) ?? {};
              a.data = { ...data, workspaceId };
              break;
            }
            case "createMany": {
              const data = a.data;
              if (Array.isArray(data)) {
                a.data = data.map((row) => ({
                  ...(row as Record<string, unknown>),
                  workspaceId,
                }));
              } else if (data && typeof data === "object") {
                a.data = { ...(data as Record<string, unknown>), workspaceId };
              }
              break;
            }
            case "upsert": {
              const where = (a.where as Record<string, unknown> | undefined) ?? {};
              const create = (a.create as Record<string, unknown> | undefined) ?? {};
              const update = (a.update as Record<string, unknown> | undefined) ?? {};
              a.where = { ...where, workspaceId };
              a.create = { ...create, workspaceId };
              a.update = { ...update, workspaceId };
              break;
            }
            default:
              break;
          }

          return query(a as Prisma.Args<unknown, typeof operation>);
        },
      },
    },
  });
}

export type ScopedDb = ReturnType<typeof scopedDb>;
