import type { NextAuthConfig } from "next-auth";

// Edge-safe Auth.js config. No database or bcrypt imports here — those live in
// `auth.ts`, which is only loaded in the Node runtime.
//
// `Session` and `JWT` are augmented in `next-auth.d.ts` to carry
// `userId / workspaceId / role`, so the callbacks below don't need casts.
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
      // Client share links for proposals are public (the token is the key).
      if (path.startsWith("/p/")) return true;
      // Inbound lead feed (website-lead, cal-booking): authenticated by its own
      // inbound key (bearer header, or ?key= for Cal.com webhooks).
      if (path.startsWith("/api/inbound/")) return true;
      // Published landing pages for the website: authenticated by the
      // LANDING_PAGES_API_TOKEN bearer header inside the route.
      if (path.startsWith("/api/public/landing-pages/")) return true;
      // Vercel Cron routes: no session; each route requires the CRON_SECRET
      // bearer header (constant-time compare, fails closed when unset).
      if (path.startsWith("/api/cron/")) return true;
      // Background AI job steps: server-to-server, authenticated by an HMAC
      // of the job id (lib/ai/jobs/logic.ts). No session.
      if (/^\/api\/ai\/jobs\/[^/]+\/step$/.test(path)) return true;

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
        // `user` comes from the Credentials provider's `authorize` return.
        if (user.id) token.userId = user.id;
        if (user.workspaceId) token.workspaceId = user.workspaceId;
        if (user.role) token.role = user.role;
      }
      if (trigger === "update" && session) {
        if (session.workspaceId) token.workspaceId = session.workspaceId;
        if (session.role) token.role = session.role;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.userId) session.userId = token.userId;
      if (token.workspaceId) session.workspaceId = token.workspaceId;
      if (token.role) session.role = token.role;
      return session;
    },
  },
  providers: [],
} satisfies NextAuthConfig;
