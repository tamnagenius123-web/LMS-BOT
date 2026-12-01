// DP03.3 repair r7 — the final UX/a11y re-audit's nonblocking items. U1 (WCAG 2.2 2.4.11): on arrival the stage's gate
// has focused the id field, so gatePlacement keeps that field and its label inside the band between the top bar and the
// dock at every width — at 360 740 the title → id row window does not fit, and the trust block's first line → id row wins
// (the title may go above); at 390 844 the title, the trust block and the id row all stand in it as before. U4: the id
// field's description is the trust block's first two lines, not all three (trustBlock). The browser half is
// check-onboarding.mjs group r7 (R7A–R7D; U2 the landing dock under an option's palette and U3 the menu's separator are
// browser-only).
import assert from "node:assert/strict";
import test from "node:test";
import { TRUST } from "../apps/web/src/core/onboarding/flow.js";
import { TRUST_LINE_ID, trustBlock } from "../apps/web/src/core/onboarding/gate-sheet.js";
import { gatePlacement, type GateParts } from "../apps/web/src/core/onboarding/stage.js";

type Ext = readonly [number, number];
const inBand = (e: Ext | null, band: Ext, dy: number) => !!e && e[0] - dy >= band[0] && e[1] - dy <= band[1];
const GAP = [12, 16] as const; // stage.ts KEEP_GAP, REVEAL_GAP

/** The signed-out gate as 360 740 laid it out at da0955f3 (option c, 00 바로 학교 계정 연결, before any scroll; the dock
 *  folded to its button row while the id field has focus). */
const N360: GateParts = { head: [267, 291], title: [299, 324], first: [328, 385], trust: [437, 463], field: [801, 866], row: [959, 1003], cell: [254, 1020] };
const BAND360 = [52, 611] as const;
/** 390 844 at da0955f3 (the same gate, the same entry): the band holds title → id row. */
const N390: GateParts = { head: [104, 128], title: [136, 161], first: [165, 222], trust: [274, 300], field: [638, 703], row: [796, 840], cell: [91, 857] };
const BAND390 = [52, 715] as const;

test("U1 arrival at 360 740: the focused id row and the trust block's first line stand in the band; the title may go above", () => {
  assert.ok(N360.field![1] - N360.title[0] > BAND360[1] - BAND360[0], "fixture: title → id row does not fit in the band");
  const dy = gatePlacement(N360, BAND360, { arrive: true }, GAP);
  assert.ok(inBand(N360.field, BAND360, dy), `the id row ${N360.field} is in ${BAND360} after scrolling ${dy}`);
  assert.ok(inBand(N360.trust, BAND360, dy), `the trust block's first line ${N360.trust} is in ${BAND360} after ${dy}`);
  // brought in the nearest way (the id row on the band's bottom less the 16px gap, so the most of the gate above it shows),
  // then 3px further: the title goes wholly under the top bar (2px past its edge for the whole-pixel offsets), not a
  // sliver of its glyphs at the bar's edge — what the r7 browser run showed at 271
  assert.equal(N360.title[1] - dy, BAND360[0] - 2, "the title ends 2px above the top bar's bottom edge");
  assert.equal(N360.field![1] - dy, BAND360[1] - GAP[1] - 3);
});

test("U1: a title left above the window is never cut by the top bar's edge; it stays only when clearing it would push the window out of the band", () => {
  // title → id row is 463px, the band 460: the trust line → id row (385px) comes up the nearest way (31px), which would
  // leave the title's last 7px under the top bar; it goes 9px further, wholly under it (2px past the edge)
  const p: GateParts = { head: [40, 64], title: [72, 98], first: [102, 140], trust: [150, 176], field: [470, 535], row: [600, 640], cell: [30, 660] };
  const band = [60, 520] as const, dy = gatePlacement(p, band, { arrive: true }, GAP);
  assert.equal(dy, 40);
  assert.equal(p.title[1] - dy, band[0] - 2, "the title ends 2px above the band's top");
  assert.ok(inBand(p.field, band, dy) && inBand(p.trust, band, dy));
  // the window fills the band less its gaps: clearing the title pushes the trust line into the top gap, still in the band
  // (repair r8: r7 left the title's last 7px under the bar here — the sliver R7A fails in the browser)
  const tight: GateParts = { ...p, trust: [103, 129] }, d2 = gatePlacement(tight, band, { arrive: true }, GAP);
  assert.equal(d2, 40, "on past the title, 9px further than the nearest way");
  assert.equal(tight.title[1] - d2, band[0] - 2, "the title ends 2px above the band's top");
  assert.ok(inBand(tight.field, band, d2) && inBand(tight.trust, band, d2));
  // only a window that fills the whole band keeps a sliver: clearing the title would push the window out of it
  const full: GateParts = { ...p, title: [80, 106], first: null, trust: [107, 133], field: [474, 539] }, fb = [60, 492] as const;
  const d3 = gatePlacement(full, fb, { arrive: true }, GAP);
  assert.equal(d3, 47, "the window exactly in the band, untouched");
  assert.ok(inBand(full.trust, fb, d3) && inBand(full.field, fb, d3));
});

test("U1 arrival at 390 844: unchanged — the title, the trust block's first line and the id row all in the band", () => {
  const dy = gatePlacement(N390, BAND390, { arrive: true }, GAP);
  for (const k of ["title", "trust", "field"] as const) assert.ok(inBand(N390[k], BAND390, dy), `${k} ${N390[k]} in ${BAND390} after ${dy}`);
  assert.ok(!inBand(N390.row, BAND390, dy), "[연결하기] still waits under the dock until the student touches the form (keepForm)");
});

test("U1 arrival in a band too short for the trust line → id row: the focused id row alone, never the title over a hidden field", () => {
  const band = [52, 300] as const; // 248px: trust → id row is 429px
  for (const p of [N360, N390]) {
    const dy = gatePlacement(p, band, { arrive: true }, GAP);
    assert.ok(inBand(p.field, band, dy), `the id row ${p.field} in ${band} after ${dy}`);
  }
});

test("U1 is arrival only: after an answer the title and its first line still win when title → id row does not fit (R5B)", () => {
  const dy = gatePlacement(N360, [52, 400], { arrive: false }, GAP);
  assert.ok(inBand(N360.title, [52, 400], dy) && inBand(N360.first, [52, 400], dy), `after ${dy}`);
});

/** A document that only makes elements (what trustBlock uses): each keeps its class, id, text and appended children. */
interface Made { tag: string; className: string; id: string; textContent: string; kids: (Made | string)[] }
const fakeDoc = () => ({
  createElement: (tag: string) => {
    const n = { tag, className: "", id: "", textContent: "", kids: [] as (Made | string)[], append(...xs: (Made | string)[]) { n.kids.push(...xs); } };
    return n;
  },
}) as unknown as Document;
const text = (n: Made | string): string => typeof n === "string" ? n : n.textContent + n.kids.map(text).join("");

test("U4: the id field's description is the trust block's first two lines; the block still says all three, as one block", () => {
  for (const id of [TRUST_LINE_ID.stage, TRUST_LINE_ID.sheet]) {
    const block = trustBlock(fakeDoc(), TRUST.join("\n"), id) as unknown as Made;
    assert.equal(block.tag, "p");
    assert.equal(block.className, "lms-gate__trust");
    assert.equal(block.id, "", "the id is not on the whole block");
    const described = block.kids.filter((k): k is Made => typeof k !== "string" && k.id === id);
    assert.equal(described.length, 1, `exactly one part carries ${id}`);
    assert.equal(described[0]!.textContent, `${TRUST[0]}\n${TRUST[1]}`, "who runs the site, where the password goes");
    assert.ok(!described[0]!.textContent.includes(TRUST[2]), "not what happens later");
    assert.equal(text(block), TRUST.join("\n"), "drawn as before: the three lines in order");
  }
});
