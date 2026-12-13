import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { exportSlides } from "../packages/core/src/slide-export.js";
import type { SlideTheme } from "../packages/core/src/slide-html.js";

const tokens = JSON.parse(readFileSync(new URL("../docs/design/sk03-design/tokens.v0.1.0.json", import.meta.url), "utf8")) as {
  themes: { paper: { color: Record<string, { cssVar: string; value: string }> } };
  type: { title: { pt: number }; body: { pt: number } };
};
const theme: SlideTheme = { name: "paper", colors: tokens.themes.paper.color };

test("motion degrades to a static frame on the PPTX adapter and the Slides sharing target", () => {
  const exported = exportSlides([
    { id: "cover", title: "표지", body: "정지", motionRequired: true },
  ], theme);
  assert.equal(exported.frames[0]?.motion, "static-frame");
  assert.equal(exported.pptx[0]?.motion, "static-frame");
  assert.equal(exported.pptx[0]?.backgroundHex, "FBFBF9");
  assert.equal(exported.pptx[0]?.titlePt, tokens.type.title.pt);
  assert.equal(exported.pptx[0]?.bodyPt, tokens.type.body.pt);
  assert.equal(exported.pptx[0]?.widthIn, 1280 / 96);
  assert.equal(exported.googleSlides.sharingTarget, true);
  assert.equal(exported.googleSlides.pages[0]?.objectId, "cover");
  assert.equal(exported.googleSlides.pages[0]?.motion, "static-frame");
});

test("an empty deck and a duplicate id are refused", () => {
  assert.throws(() => exportSlides([], theme), /needs a slide/);
  assert.throws(() => exportSlides([
    { id: "a", title: "하나", body: "", motionRequired: false },
    { id: "a", title: "둘", body: "", motionRequired: false },
  ], theme), /unique/);
});
