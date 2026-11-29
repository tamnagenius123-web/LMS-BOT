// Token contrast check — reads tokens.css and verifies every text/background pair the v2 「조간」 system uses,
// on newsprint (조간) and on the night edition (야간판), plus the dale-ui stock of 별책부록 (--du-*).
// Run: node ui-library/product/tests/contrast.test.mjs
// Scope: WCAG 2.x contrast ratio of declared token pairs only. Not an accessibility audit.
// A pair whose token is missing fails (a renamed token must not silently drop out of the check).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "..", "tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function block(selector) {
  const start = css.indexOf(selector + " {");
  if (start < 0) throw new Error(`missing block ${selector}`);
  return css.slice(start, css.indexOf("\n}", start));
}
function vars(text) {
  const out = {};
  for (const m of text.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gi)) out[m[1]] = m[2].toLowerCase();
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

// [foreground, background, minimum, edition?] — 4.5 for text (every pair here carries 12px+ Korean somewhere), 3 for shapes.
const T = 4.5, S = 3;
const pairs = [
  // newsprint: ink ladder on every paper stock (page, 원문 clipping stock, agent tint screen, pressed/hatch base)
  ...["--paper", "--stock", "--screen", "--screen-2"].flatMap((bg) => [["--ink", bg, T], ["--ink-2", bg, T], ["--ink-3", bg, T]]),
  ["--stock", "--ink", T],                                   // inverted kicker tags, D-1 row, 원문 tab, folio
  // live red — needs-you only: white on the band/button, live text on paper and stock, the bar as a shape
  ["--on-live", "--live", T], ["--live-ink", "--paper", T], ["--live-ink", "--stock", T], ["--live", "--paper", S, "조간"],
  // (at night the live fill is 2.9:1 against the paper as a bare shape; it never appears bare — it always carries --on-live text)
  // failed — gold: ink ✕ on the gold fill, failed text on paper, stock and the 알립니다 tint
  ["--on-fail", "--fail", T], ["--fail-ink", "--paper", T], ["--fail-ink", "--stock", T], ["--fail-ink", "--fail-bg", T], ["--ink", "--fail-bg", T],
  // collected — quiet green glyph and +n
  ["--ok", "--paper", T], ["--ok", "--stock", T], ["--ok", "--screen", T],
  // video-sourced — blue ▶ chip, timecode, 후보 box
  ["--on-video", "--video", T], ["--video", "--paper", T], ["--video", "--stock", T], ["--video", "--video-bg", T], ["--ink", "--video-bg", T],
  // highlighter on the clipping
  ["--ink", "--mk-core", T], ["--ink-2", "--mk-core", T],
  // 윤전실 (press room) ladder: text and state colors on every step
  ...["--press-0", "--press-1", "--press-2", "--press-3"].flatMap((bg) => [["--on-press", bg, T], ["--on-press-2", bg, T]]),
  ...["--press-0", "--press-1", "--press-2"].flatMap((bg) => [["--ok-press", bg, T], ["--live-press", bg, T], ["--fail-press", bg, T], ["--video-press", bg, T]]),
  ["--on-fail", "--fail-press", T],
  // colophon (dark imprint) — same ladder as the press room
  ["--on-press-2", "--press-0", T],
  // 별책부록: dale-ui stock (slate, violet brand, tone pairs, markers)
  ...["--du-canvas", "--du-surface", "--du-surface-2"].flatMap((bg) => [["--du-ink", bg, T], ["--du-ink-2", bg, T], ["--du-ink-3", bg, T]]),
  ["--du-brand-fg", "--du-surface", T], ["--du-brand-fg", "--du-brand-bg", T], ["--du-on-brand", "--du-brand-solid", T],
  ["--du-ok-fg", "--du-ok-bg", T], ["--du-ok-fg", "--du-surface", T], ["--du-ok-solid", "--du-surface", S],
  ["--du-warn-fg", "--du-warn-bg", T], ["--du-on-warn", "--du-warn-solid", T],
  ["--du-bad-fg", "--du-bad-bg", T], ["--du-bad-fg", "--du-surface", T], ["--du-bad-solid", "--du-surface", S],
  ["--du-info-fg", "--du-info-bg", T], ["--du-info-fg", "--du-surface", T],
  ["--du-paper-ink", "--du-paper", T], ["--du-paper-meta", "--du-paper", T],
  ...["--mk-core", "--mk-vocab", "--mk-evid"].flatMap((bg) => [["--du-ink", bg, T], ["--du-ink-2", bg, T]]),
];

let failed = 0, checked = 0;
for (const [theme, t] of [["조간", light], ["야간판", dark]]) {
  for (const [fg, bg, min, edition] of pairs) {
    if (edition && edition !== theme) continue;
    checked++;
    if (!t[fg] || !t[bg]) { failed++; console.log(`FAIL ${theme} ${fg} on ${bg}: token missing`); continue; }
    const r = ratio(t[fg], t[bg]);
    const ok = r >= min;
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"} ${theme.padEnd(3)} ${fg} on ${bg}  ${r.toFixed(2)}:1 (min ${min})`);
  }
}
console.log(failed ? `\n${failed} pair(s) below minimum or missing` : `\nall ${checked} pairs meet their minimum`);
process.exit(failed ? 1 : 0);
