import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderSlidesHtml, type SlideTheme } from "../packages/core/src/slide-html.js";

const tokens = JSON.parse(readFileSync(new URL("../docs/design/sk03-design/tokens.v0.1.0.json", import.meta.url), "utf8")) as {
  themes: { paper: { color: Record<string, { cssVar: string; value: string }> } };
};
const theme: SlideTheme = { name: "paper", colors: tokens.themes.paper.color };

test("paper tokens become CSS variables and slide text is escaped", () => {
  const html = renderSlidesHtml([
    { id: "cover", title: "주의 & <제목>", body: "본문", motionRequired: false },
  ], theme);
  assert.match(html, /--slide-bg:#FBFBF9/);
  assert.match(html, /data-theme="paper"/);
  assert.match(html, /주의 &amp; &lt;제목&gt;/);
  assert.equal(html.includes("pptx"), false);
});

test("an empty deck and a motion-dependent slide are refused", () => {
  assert.throws(() => renderSlidesHtml([], theme), /needs a slide/);
  assert.throws(() => renderSlidesHtml([
    { id: "move", title: "등장", body: "움직여야 의미가 있다", motionRequired: true },
  ], theme), /motion/);
});
