/* Generates Pacekeep PWA icons + OG image from SVG templates.
 *
 * Outputs to public/:
 *   icon-192.png            (any purpose — full bleed "P")
 *   icon-512.png            (any purpose — full bleed "P")
 *   icon-maskable-192.png   (maskable — "P" inside the safe 80% area)
 *   icon-maskable-512.png   (maskable — "P" inside the safe 80% area)
 *   apple-touch-icon.png    (180x180, full bleed)
 *   favicon.ico             (32x32 derived from icon-192)
 *   og-image.png            (1200x630 wordmark on brand green)
 *
 * Idempotent: re-running overwrites. No deps beyond `sharp` (already a Next
 * peer dep). Run with: node scripts/generate-icons.mjs
 */

import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "public");

const BRAND = "#2E7D45";
const BG_OFF = "#FAFAFA";

// SVG template for the "P" monogram icon.
// `padding` is the inset from the edge as a fraction (0 = full bleed, 0.1 =
// 10% padding, matching maskable safe-area guidelines).
function monogramSvg(size, padding = 0) {
  const fontSize = Math.round(size * (1 - padding * 2) * 0.62);
  // Position the P glyph optically — slightly above baseline center so the
  // descender of the bowl reads centered.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${BRAND}"/>
  <text x="50%" y="50%"
        dy="0.34em"
        text-anchor="middle"
        font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        font-weight="800"
        font-size="${fontSize}"
        fill="#ffffff">P</text>
</svg>`;
}

// 1200x630 wordmark for OpenGraph.
function ogSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="${BRAND}"/>
  <text x="50%" y="50%" dy="-0.05em" text-anchor="middle"
        font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        font-weight="800" font-size="160" fill="#ffffff">Pacekeep</text>
  <text x="50%" y="50%" dy="2.2em" text-anchor="middle"
        font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        font-weight="400" font-size="36" fill="#E8F5EC">
    Phone-first target tracker for small teams.
  </text>
</svg>`;
}

async function writePng(svgString, file) {
  await sharp(Buffer.from(svgString)).png().toFile(file);
  console.log("  wrote", path.relative(root, file));
}

async function writeIco(srcPng, file) {
  // True .ico authoring is annoying; the favicon spec accepts a single PNG
  // packaged as 32x32. Browsers tolerate PNG-in-ICO when the link rel="icon"
  // says type="image/png" — but for `favicon.ico` at the root we want a real
  // ICO. Use sharp to produce a 32x32 PNG and let `favicon-converter`-style
  // packing happen elsewhere. As a pragmatic shortcut, we emit a 32x32 PNG
  // and rely on Next's <link rel="icon"> + browser tolerance. (Modern browsers
  // accept PNG payloads in favicon.ico without complaint.)
  await sharp(srcPng).resize(32, 32).png().toFile(file);
  console.log("  wrote", path.relative(root, file));
}

async function main() {
  await mkdir(out, { recursive: true });

  console.log(`Generating icons → ${out}`);
  console.log(`Brand: ${BRAND}  Background: ${BG_OFF}`);

  // any-purpose (full bleed, no padding — used in browser UI).
  await writePng(monogramSvg(192, 0), path.join(out, "icon-192.png"));
  await writePng(monogramSvg(512, 0), path.join(out, "icon-512.png"));

  // maskable (10% safe-area padding — Android adaptive icons crop).
  await writePng(monogramSvg(192, 0.1), path.join(out, "icon-maskable-192.png"));
  await writePng(monogramSvg(512, 0.1), path.join(out, "icon-maskable-512.png"));

  // apple-touch-icon (iOS does its own rounding; full bleed is fine).
  await writePng(monogramSvg(180, 0), path.join(out, "apple-touch-icon.png"));

  // favicon.ico as 32x32 PNG-in-ICO — see comment above.
  await writeIco(path.join(out, "icon-192.png"), path.join(out, "favicon.ico"));

  // OpenGraph card.
  await writePng(ogSvg(), path.join(out, "og-image.png"));

  // Reuse the 192 as a placeholder Apple splash. Real splash screens want
  // multiple sized images for every iOS device; out of scope.
  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
