// Option C's live 노트 (the 1440 E2E's finding #5 on d961b52): 다음에 공부할 것 sat between the cover and the page, so the
// page's icon tile (.pico, pulled 32px up onto the cover's edge like the preview's '복' tile) rode up onto its last lines.
// It now follows the page in the markup (reading order and looks alike); the page meets the cover as in the preview, and
// a missing-note line between them pushes the tile down instead of under it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = (file: string) => readFileSync(`apps/web/src/options/c/${file}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (sheet: string, selector: string) => {
  const at = sheet.indexOf(selector + " {");
  assert.ok(at >= 0, `${selector} has a rule`);
  return sheet.slice(at, sheet.indexOf("}", at));
};
const px = (body: string, prop: string) => {
  const m = new RegExp(`(?:^|[;{\\s])${prop}:\\s*([^;}]+)`).exec(body);
  return m ? m[1]!.trim().split(/\s+/).map(v => v === "0" ? 0 : parseFloat(v)) : [];
};

test("노트: 다음에 공부할 것 follows the page in the markup, never between the cover and the page", () => {
  const source = readFileSync("apps/web/src/options/c/notes.ts", "utf8");
  const wrap = /<div class="npage-wrap">([\s\S]*?)<aside class="nmargin"/.exec(source)?.[1] ?? "";
  const cover = wrap.indexOf('class="cover'), page = wrap.indexOf('<article class="npage" id="c-npage">'),
    end = wrap.indexOf("</article>"), next = wrap.indexOf('id="c-next-study"');
  assert.ok(cover >= 0 && page > cover && end > page, "cover, then the page");
  assert.ok(next > end, "다음에 공부할 것 comes after the page");
});

test("노트: the page meets the cover like the preview's; 다음에 공부할 것 sits a hairline below it", () => {
  const live = css("css/live.css"), notes = css("css/notes.css");
  const drafts = rule(live, "#c-npage > .lms-study-drafts");
  assert.ok(px(drafts, "padding")[0]! >= 24, "core's 복습 노트 title keeps the preview's gap under the cover");
  const next = rule(live, ".c-next-study > .next-study");
  assert.ok(px(next, "margin")[0]! >= 24, "apart from the page above it");
  assert.match(next, /border-top: 1px solid var\(--line\)/);
  const tile = rule(notes, ".live-gone + .npage > .pico");
  assert.ok(px(tile, "margin-top")[0]! >= 0, "after a missing-note line the tile sits below it, never over its words");
  assert.ok(px(rule(notes, ".pico"), "margin-top")[0]! < 0, "on the cover's edge the tile still overlaps the cover, as in the preview");
});
