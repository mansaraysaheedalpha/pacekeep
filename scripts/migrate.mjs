// Runs `prisma migrate deploy` before `next build`.
//
// - Only production builds migrate. Preview builds share the production
//   DATABASE_URL, and a pull request must never migrate production.
//   On Vercel, a build whose environment can't be identified is treated
//   as a preview (skip) rather than risk it.
// - Migrations run over Neon's DIRECT connection, not the "-pooler" one:
//   Prisma's advisory lock is unreliable through PgBouncer and caused
//   P1002 lock timeouts. Uses DIRECT_URL if set, otherwise derives it
//   from DATABASE_URL by dropping "-pooler" from the host.
// - Retries on P1001 (can't reach the server): a Neon compute that has
//   scaled to zero can take a few seconds to wake. The connect timeout is
//   also raised so the first attempt usually waits it out.
// - Retries on P1002 in case two production builds overlap.
//   If P1002 persists, a lock leaked by an old pooled connection is
//   still held; end it in Neon's SQL editor:
//     SELECT pg_terminate_backend(pid) FROM pg_locks
//     WHERE locktype = 'advisory' AND objid = 72707369;
import { spawnSync } from "node:child_process";

const env = process.env.VERCEL_ENV ?? process.env.VERCEL_TARGET_ENV;
const ref = process.env.VERCEL_GIT_COMMIT_REF;
console.log(`[migrate] VERCEL=${process.env.VERCEL ?? "-"} VERCEL_ENV=${env ?? "-"} ref=${ref ?? "-"}`);

if (process.env.VERCEL) {
  const isProduction = env === "production" || (!env && ref === "main");
  if (!isProduction) {
    console.log("[migrate] Not a production build: skipping prisma migrate deploy.");
    process.exit(0);
  }
}

function directUrl() {
  if (process.env.DIRECT_URL) return process.env.DIRECT_URL;
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    if (u.hostname.includes("-pooler.")) {
      u.hostname = u.hostname.replace("-pooler.", ".");
      u.searchParams.delete("pgbouncer");
      if (!u.searchParams.has("connect_timeout")) u.searchParams.set("connect_timeout", "30");
      console.log("[migrate] Using Neon direct connection for migrations.");
      return u.toString();
    }
  } catch {
    /* fall through */
  }
  return raw;
}

const childEnv = { ...process.env };
const direct = directUrl();
if (direct) childEnv.DATABASE_URL = direct;

const ATTEMPTS = 4;
for (let i = 1; i <= ATTEMPTS; i++) {
  const r = spawnSync("npx", ["prisma", "migrate", "deploy"], {
    encoding: "utf8",
    env: childEnv,
    shell: process.platform === "win32",
  });
  process.stdout.write(r.stdout ?? "");
  process.stderr.write(r.stderr ?? "");
  if (r.status === 0) process.exit(0);
  const out = `${r.stdout}${r.stderr}`;
  const code = out.includes("P1002") ? "P1002" : out.includes("P1001") ? "P1001" : null;
  if (!code || i === ATTEMPTS) process.exit(r.status ?? 1);
  const wait = 15 * i;
  const why = code === "P1002" ? "Lock busy" : "Database not reachable yet (waking up?)";
  console.log(`[migrate] ${why} (${code}), retrying in ${wait}s (${i}/${ATTEMPTS - 1})…`);
  await new Promise((res) => setTimeout(res, wait * 1000));
}
