import type { NextAuthConfig } from "next-auth";

// Edge-safe Auth.js config. No database or bcrypt imports here — those live in
// `auth.ts`, which is only loaded in the Node runtime.
export const authConfig = {
  session: { strategy: "jwt" },
  pages: {
    signIn: "/signin",
  },
  callbacks: {
    authorized({ auth, request }) {
      const isAuthed = !!auth?.user;
      const path = request.nextUrl.pathname;
      const isAuthPage = path === "/signin" || path === "/signup";

      if (isAuthPage) {
        if (isAuthed) {
          return Response.redirect(new URL("/", request.nextUrl));
        }
        return true;
      }

      return isAuthed;
    },
    async jwt({ token, user, trigger, session }) {
      if (user) {
        const u = user as {
          id?: string;
          workspaceId?: string;
          role?: "admin" | "member";
        };
        if (u.id) token.userId = u.id;
        if (u.workspaceId) token.workspaceId = u.workspaceId;
        if (u.role) token.role = u.role;
      }
      if (trigger === "update" && session) {
        const s = session as {
          workspaceId?: string;
          role?: "admin" | "member";
        };
        if (s.workspaceId) token.workspaceId = s.workspaceId;
        if (s.role) token.role = s.role;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.userId) {
        (session as { userId?: string }).userId = token.userId as string;
      }
      if (token.workspaceId) {
        (session as { workspaceId?: string }).workspaceId =
          token.workspaceId as string;
      }
      if (token.role) {
        (session as { role?: string }).role = token.role as string;
      }
      return session;
    },
  },
  providers: [],
} satisfies NextAuthConfig;
