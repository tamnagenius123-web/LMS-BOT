import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

// DP04.15 unit 2: the CI guard for option C's non-text contrast, focus and colour-only state. The Chromium audit
// (tests/c-nontext-chromium.mjs, not in CI) measured every Tab stop, field, state mark and toggle; the CSS it relies on
// is pinned here so a later edit that reintroduces a failure fails in CI.
const dir = "apps/web/src/options/c/";
const sheets = [`${dir}style.css`, ...readdirSync(`${dir}css`).filter(f => f.endsWith(".css")).map(f => `${dir}css/${f}`)];
const css = Object.fromEntries(sheets.map(f => [f, readFileSync(f, "utf8")]));
const app = css[`${dir}css/app.css`]!;
function block(selector: string): Record<string, string> {
  const start = app.indexOf(`${selector} {`), body = app.slice(start, app.indexOf("\n}", start));
  return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map(m => [m[1]!, m[2]!.toLowerCase()]));
}
const light = block(":root"), dark = { ...light, ...block('[data-theme="dark"]') };
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
/** Every rule (selector + body) across option C's stylesheets. */
const rules = Object.entries(css).flatMap(([file, text]) => [...text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(m => ({ file, selector: m[1]!.trim(), body: m[2]! })));

for (const [theme, palette] of [["light", light], ["dark", dark]] as const) {
  test(`${theme}: --field-edge, the edge of every form field, reaches 3:1 on every surface (WCAG 1.4.11)`, () => {
    const low = ["canvas", "pane", "field", "field-2", "side"].map(s => [s, ratio(palette["field-edge"]!, palette[s]!)] as const)
      .filter(([, r]) => r < 3).map(([s, r]) => `--field-edge on --${s} = ${r.toFixed(2)}:1`);
    assert.deepEqual(low, []);
  });
}

test("no option C form field draws its edge with the divider token --line (1.25-1.37:1 measured)", () => {
  const offenders = rules.filter(r => /\b(input|select|textarea)\b|\.cmdk-in\b|\.composer\b/.test(r.selector) && !/::?placeholder|focus/.test(r.selector)
    && /border(-color|-bottom|-top)?\s*:[^;]*var\(--line\)/.test(r.body)).map(r => `${r.file}: ${r.selector}`);
  assert.deepEqual(offenders, []);
});

test("an unpressed toggle is never shown by opacity alone (faded text fell to ~2.7:1 and forced colours erase the rest)", () => {
  const faded = rules.filter(r => /aria-pressed="false"/.test(r.selector) && /opacity\s*:/.test(r.body)).map(r => `${r.file}: ${r.selector}`);
  assert.deepEqual(faded, []);
});

test("pressed toggles and box-shadow focus rings keep an outline forced colours can paint", () => {
  const need = [".chip[aria-pressed=\"true\"]", ".wb-tools .tb[aria-pressed=\"true\"]", ".cmdk-in:focus-within", ".composer:focus-within", ".aib .ask input:focus-visible"];
  const missing = need.filter(sel => !rules.some(r => r.selector.split(",").map(s => s.trim()).includes(sel) && /outline\s*:\s*\d/.test(r.body)));
  assert.deepEqual(missing, []);
});
