// Token contrast check — reads tokens.css and verifies the text/background pairs the
// screens actually use. Run: node ui-library/product/tests/contrast.test.mjs
// Scope: WCAG 2.x contrast ratio of declared token pairs only. Not an accessibility audit.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "..", "tokens.css"), "utf8");

function block(selector) {
  const start = css.indexOf(selector + " {");
  if (start < 0) throw new Error(`missing block ${selector}`);
  return css.slice(start, css.indexOf("\n}", start));
}
function vars(text) {
  const out = {};
  for (const m of text.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)) out[m[1]] = m[2].toLowerCase();
  return out;
}
const light = vars(block(":root"));
const dark = { ...light, ...vars(block('[data-theme="dark"]')) };

function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// [foreground, background, minimum] — 4.5 for text, 3 for glyph/UI shapes.
const pairs = [
  ["--ink", "--canvas", 4.5], ["--ink-2", "--canvas", 4.5], ["--ink-3", "--canvas", 4.5],
  ["--ink-3", "--surface", 4.5], ["--ink-3", "--surface-2", 4.5],
  ["--brand-fg", "--surface", 4.5], ["--brand-fg", "--brand-bg", 4.5], ["--on-brand", "--brand-solid", 4.5],
  ["--ok-fg", "--ok-bg", 4.5], ["--ok-fg", "--surface", 4.5], ["--ok-solid", "--surface", 3],
  ["--warn-fg", "--warn-bg", 4.5], ["--on-warn", "--warn-solid", 4.5],
  ["--bad-fg", "--bad-bg", 4.5], ["--bad-fg", "--surface", 4.5], ["--bad-solid", "--surface", 3],
  ["--info-fg", "--info-bg", 4.5], ["--info-fg", "--surface", 4.5],
  ["--paper-ink", "--paper", 4.5], ["--paper-meta", "--paper", 4.5],
  // study markers: body text (--ink) and the marker legend labels (.mk-legend → --ink-2) sit on the fills
  ["--ink", "--mk-core", 4.5], ["--ink", "--mk-vocab", 4.5], ["--ink", "--mk-evid", 4.5],
  ["--ink-2", "--mk-core", 4.5], ["--ink-2", "--mk-vocab", 4.5], ["--ink-2", "--mk-evid", 4.5],
  ["--course-1", "--surface", 3], ["--course-2", "--surface", 3], ["--course-3", "--surface", 3],
  ["--course-4", "--surface", 3], ["--course-5", "--surface", 3], ["--course-6", "--surface", 3],
];

let failed = 0;
for (const [theme, t] of [["light", light], ["dark", dark]]) {
  for (const [fg, bg, min] of pairs) {
    if (theme === "dark" && fg.startsWith("--course-")) continue; // stripes are light-theme QA'd only
    const r = ratio(t[fg], t[bg]);
    const ok = r >= min;
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"} ${theme.padEnd(5)} ${fg} on ${bg}  ${r.toFixed(2)}:1 (min ${min})`);
  }
}
console.log(failed ? `\n${failed} pair(s) below minimum` : `\nall ${pairs.length * 2 - 6} pairs meet their minimum`);
process.exit(failed ? 1 : 0);
