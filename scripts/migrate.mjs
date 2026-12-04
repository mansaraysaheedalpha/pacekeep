// Runs `prisma migrate deploy` before `next build`.
//
// - Skipped on Vercel preview builds: previews share the production
//   DATABASE_URL, and a pull request must never migrate production.
// - Retries on P1002 (advisory-lock timeout), which happens when two
//   builds try to migrate at the same moment.
import { spawnSync } from "node:child_process";

if (process.env.VERCEL_ENV === "preview") {
  console.log("[migrate] Preview build: skipping prisma migrate deploy.");
  process.exit(0);
}

const ATTEMPTS = 4;
for (let i = 1; i <= ATTEMPTS; i++) {
  const r = spawnSync("npx", ["prisma", "migrate", "deploy"], {
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  process.stdout.write(r.stdout ?? "");
  process.stderr.write(r.stderr ?? "");
  if (r.status === 0) process.exit(0);
  const lockTimeout = `${r.stdout}${r.stderr}`.includes("P1002");
  if (!lockTimeout || i === ATTEMPTS) process.exit(r.status ?? 1);
  const wait = 15 * i;
  console.log(`[migrate] Lock busy (P1002), retrying in ${wait}s (${i}/${ATTEMPTS - 1})…`);
  await new Promise((res) => setTimeout(res, wait * 1000));
}
