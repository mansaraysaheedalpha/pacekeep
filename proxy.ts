import NextAuth from "next-auth";
import { authConfig } from "./auth.config";

// Edge-runtime proxy (Next 16 successor to middleware.ts). Uses the
// bcrypt-free authConfig so it can run in the Edge runtime. The actual
// credential check lives in `auth.ts` and runs only inside the Node runtime
// via the Credentials provider's `authorize` callback.
const { auth } = NextAuth(authConfig);

export default auth;

export const config = {
  matcher: [
    "/((?!api/auth|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
