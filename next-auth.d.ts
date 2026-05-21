// Augment Auth.js v5 types so TypeScript recognises the workspace-scoped
// fields we carry in the session.
// Loaded automatically because the file lives in the project root.

import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    userId?: string;
    workspaceId?: string;
    role?: "admin" | "member";
  }

  interface User {
    workspaceId?: string;
    role?: "admin" | "member";
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    userId?: string;
    workspaceId?: string;
    role?: "admin" | "member";
  }
}
