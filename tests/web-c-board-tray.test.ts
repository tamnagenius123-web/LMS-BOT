// Option C's 보드 수집함 (the 1440 E2E's finding #8 on d961b52, and the live-vs-preview pass): the side tray was pinned
// from the header to the canvas floor, so a 수집함 holding one line still took the full height; and on a live account the
// date candidates (<lms-course-dates>) sat above the list as a flex item that cannot shrink, so a long candidate list
// pushed the list out of the clipped tray with nothing to scroll.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sheet = readFileSync("apps/web/src/options/c/css/board.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (from: string, selector: string) => {
  const at = from.indexOf(selector + " {");
  assert.ok(at >= 0, `${selector} has a rule`);
  return from.slice(at, from.indexOf("}", at));
};

test("수집함: the candidates and the list share one scrolling body under the header", () => {
  const source = readFileSync("apps/web/src/options/c/board.ts", "utf8");
  const tray = /<aside class="wb-tray"[\s\S]*?<\/aside>/.exec(source)?.[0] ?? "";
  const body = /<div class="tray-body">([\s\S]*)<\/div><\/aside>/.exec(tray)?.[1] ?? "";
  assert.match(body, /<lms-course-dates><\/lms-course-dates>/, "the live candidates scroll inside the body");
  assert.match(body, /<div class="tray-list" id="c-tray-list"><\/div>/, "so does the list");
  const scroller = rule(sheet, ".tray-body");
  assert.match(scroller, /min-height: 0/, "the body may shrink below its content, so it scrolls instead of overflowing");
  assert.match(scroller, /overflow: auto/);
  assert.match(rule(sheet, ".tray-body > .tray-list"), /overflow: visible/, "one scroller, not two nested ones");
});

test("수집함: on a desktop the side tray is as tall as what it holds, up to the canvas", () => {
  const desktop = /@media \(min-width: 761px\) \{([\s\S]*?)\n\}/.exec(sheet)?.[1] ?? "";
  const tray = rule(desktop, ".wb-tray");
  assert.match(tray, /bottom: auto/, "no longer pinned to the canvas floor");
  assert.match(tray, /max-height: calc\(100% - 88px\)/, "never taller than the old top 76 + bottom 12 frame");
  assert.match(rule(sheet, ".wb-tray"), /top: 76px; bottom: 12px/, "phones keep the sheet's own frame (max-width rules)");
});
