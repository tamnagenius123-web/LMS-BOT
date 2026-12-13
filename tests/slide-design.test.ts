import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COMPAT_ALIASES, compileDesign, lintDesign, serializeTokens, type LintRule } from "../packages/core/src/slide-design.js";
import { renderSlidesHtml } from "../packages/core/src/slide-html.js";
import { SK03_PROFILE } from "../packages/core/src/slide-profile.js";

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const design = read("docs/design/sk03-design/DESIGN.md");
const swap = (text: string, from: string, to: string): string => {
  assert.equal(text.split(from).length, 2, `fixture anchor must occur once: ${from}`);
  return text.replace(from, to);
};

test("the filed DESIGN.md lints clean and tokens.json is exactly its compiled output", () => {
  assert.deepEqual(lintDesign(design, SK03_PROFILE), []);
  assert.equal(read("docs/design/sk03-design/tokens.json"), serializeTokens(compileDesign(design, SK03_PROFILE)));
});

// The memo's D2 negative fixtures (§5.1, Source 8's linter intentions) plus the profile's own rules: each mutation of
// the filed file is reported under its rule and the compiler refuses it.
const fixtures: [string, LintRule, (t: string) => string][] = [
  ["absent frontmatter", "absent-frontmatter", t => t.slice(t.indexOf("\n---\n") + 5)],
  ["missing section", "missing-sections", t => swap(t, "\n# Shapes\n", "\n## Shapes\n")],
  ["out-of-order sections", "section-order", t => swap(swap(swap(t, "\n# Colors\n", "\n# @@\n"), "\n# Typography\n", "\n# Colors\n"), "\n# @@\n", "\n# Typography\n")],
  ["broken reference", "broken-ref", t => swap(t, `canvas: "{colors.neutral-50}"`, `canvas: "{colors.neutral-55}"`)],
  ["reference cycle", "broken-ref", t => swap(t, `scrim-opacity: "{components.scale.scrim-opacity}"`, `scrim-opacity: "{components.roles.scrim-opacity}"`)],
  ["missing primary", "missing-primary", t => swap(t, `  primary: "#4F46E5"\n`, `  primary-x: "#4F46E5"\n`)],
  ["missing typography", "missing-typography", t => swap(t, "  body-ko: {", "  body-kr: {")],
  ["unused token", "orphaned-tokens", t => swap(t, `  neutral-0: "#FFFFFF"\n`, `  neutral-0: "#FFFFFF"\n  neutral-25: "#FDFDFE"\n`)],
  ["recipe with a raw value", "recipe-ref", t => swap(t, `    background: "{components.roles.inverse}"`, `    background: "{colors.neutral-950}"`)],
  ["dark role with no default", "dark-overlay", t => swap(t, `    chart-label: "{colors.dark-950}"`, `    chart-label: "{colors.dark-950}"\n    glow: "{colors.dark-950}"`)],
  ["unsupported YAML", "parse", t => swap(t, `  sm: "6px"`, `  sm: [6px]`)],
];
for (const [name, rule, mutate] of fixtures) {
  test(`DESIGN.md with ${name} is refused (${rule})`, () => {
    const bad = mutate(design);
    assert.notEqual(bad, design);
    const found = lintDesign(bad, SK03_PROFILE);
    assert.ok(found.some(f => f.rule === rule), `expected ${rule}, got ${JSON.stringify(found)}`);
    assert.throws(() => compileDesign(bad, SK03_PROFILE), new RegExp(`refused: .*${rule}`));
  });
}

test("a DESIGN.md edit that lints clean is still refused until the profile pins it", () => {
  const edited = swap(design, "# Overview\n", "# Overview\n\nAn unpinned edit.\n");
  assert.deepEqual(lintDesign(edited, SK03_PROFILE), []);
  assert.throws(() => compileDesign(edited, SK03_PROFILE), /pinned hash/);
});

test("roles compile per target: CSS variables, Slides hex, PPTX hex/inches/points; ink overlays paper", () => {
  const { modes, themes, $meta } = compileDesign(design, SK03_PROFILE);
  assert.equal(modes.paper.html["--slide-canvas"], "#FAFBFC");
  assert.equal(modes.ink.html["--slide-canvas"], "#0B0D10");
  assert.equal(modes.ink.html["--slide-primary"], "#4F46E5", "roles the dark map leaves alone keep their default");
  assert.equal(modes.paper.html["--slide-body-ko-font"], "400 20px/1.7 Pretendard, Noto Sans KR, Malgun Gothic, sans-serif");
  assert.equal(modes.paper.slides.colors.primary, "#4F46E5");
  assert.equal(modes.paper.pptx.colors.primary, "4F46E5");
  assert.equal(modes.paper.pptx.lengthsIn["inset-x"], 64 / 96);
  assert.equal(modes.paper.pptx.typePt["body-ko"], 15);
  // HTML-only material never reaches Slides or PPTX; Slides gets no sizes while its geometry is unspecified.
  assert.equal(modes.paper.html["--slide-motion-fade-up"], "fade-up");
  assert.ok(!Object.keys(modes.paper.pptx.colors).some(k => k.startsWith("motion") || k.startsWith("duration")));
  assert.deepEqual(Object.keys(modes.paper.slides), ["colors"]);
  assert.ok($meta.unspecified.includes("targets.slides.geometry"));
  for (const [key, alias] of Object.entries(COMPAT_ALIASES)) {
    assert.equal(themes.paper.color[key]?.value, modes.paper.html[`--slide-${alias.role}`]);
  }
});

test("the SK03.1 renderer reads the generated theme", () => {
  const html = renderSlidesHtml([{ id: "cover", title: "표지", body: "본문", motionRequired: false }],
    { name: "ink", colors: compileDesign(design, SK03_PROFILE).themes.ink.color });
  assert.match(html, /--slide-bg:#0B0D10/);
  assert.match(html, /--slide-accent:#4F46E5/);
});
