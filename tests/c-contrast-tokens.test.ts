import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// DP04.15: the CI guard for option C's text contrast. tests/c-contrast-chromium.mjs measures every view, live state,
// theme and width in Chromium (not in CI); every text pair it found is a palette token drawn on a palette surface, so
// the same pairs are checked here from the palette itself (apps/web/src/options/c/css/app.css), in both themes, at
// WCAG 2.1 1.4.3's 4.5:1. A palette edit that drops a pair below the line fails this test.
const css = readFileSync("apps/web/src/options/c/css/app.css", "utf8");
function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, `app.css has a ${selector} block`);
  const body = css.slice(start, css.indexOf("\n}", start));
  return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map(m => [m[1]!, m[2]!.toLowerCase()]));
}
const light = block(":root"), dark = { ...light, ...block('[data-theme="dark"]') };
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

/** Text tokens and the surfaces they are painted on (from the Chromium measurement). */
const TEXT = ["ink", "ink-soft", "muted", "faint"];
const SURFACES = ["canvas", "pane", "field", "field-2", "side"];

for (const [theme, palette] of [["light", light], ["dark", dark]] as const) {
  test(`${theme}: every option C text token reaches 4.5:1 on every surface it is painted on`, () => {
    const low = TEXT.flatMap(t => SURFACES.map(s => ({ pair: `--${t} ${palette[t]} on --${s} ${palette[s]}`, r: ratio(palette[t]!, palette[s]!) })))
      .filter(p => p.r < 4.5).map(p => `${p.pair} = ${p.r.toFixed(2)}:1`);
    assert.deepEqual(low, []);
  });
  test(`${theme}: soft text on an --ink slab (a pressed board tool's key hint) reaches 4.5:1`, () => {
    assert.ok(ratio(palette["on-ink-soft"]!, palette.ink!) >= 4.5, `${palette["on-ink-soft"]} on ${palette.ink} = ${ratio(palette["on-ink-soft"]!, palette.ink!).toFixed(2)}:1`);
  });
  test(`${theme}: the text steps stay in order (ink > ink-soft > muted > faint) on the canvas`, () => {
    const steps = TEXT.map(t => ratio(palette[t]!, palette.canvas!));
    assert.deepEqual([...steps].sort((a, b) => b - a), steps, steps.map(s => s.toFixed(2)).join(" > "));
  });
}
