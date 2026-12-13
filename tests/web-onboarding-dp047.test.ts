// DP04.7 — after an answer the section may keep focus in the form (#861: a refusal focuses the emptied password field).
// gatePlacement keeps that focused field in the band when the title cannot stand with it (WCAG 2.2 2.4.11), as on
// arrival; without focus in the form the answer view keeps the title and its first line. The browser half is
// check-onboarding.mjs r8-answer-rejected-<o>-360x740 (O12, R8C).
import assert from "node:assert/strict";
import test from "node:test";
import { gatePlacement, type GateParts } from "../apps/web/src/core/onboarding/stage.js";

type Ext = readonly [number, number];
const GAP = [12, 16] as const; // stage.ts KEEP_GAP, REVEAL_GAP
const inBand = (e: Ext | null, band: Ext, dy: number) => !!e && e[0] - dy >= band[0] && e[1] - dy <= band[1];
/** A refused answer at a short phone height: the password field (focused) sits far below the title. */
const ANSWERED: GateParts = { head: [70, 94], title: [100, 130], first: [136, 170], trust: [200, 215], field: [700, 765], row: [775, 815], cell: [60, 830] };
const BAND = [52, 600] as const;

test("an answer with focus in the form keeps the focused field in the band when the title cannot stand with it", () => {
  assert.ok(ANSWERED.field![1] - ANSWERED.title[0] > BAND[1] - BAND[0], "fixture: title → field does not fit");
  const dy = gatePlacement(ANSWERED, BAND, { arrive: false, focused: true }, GAP);
  assert.ok(inBand(ANSWERED.field, BAND, dy), `the focused field ${ANSWERED.field} after scrolling ${dy}`);
});

test("an answer without focus in the form still brings the title and its first line", () => {
  const dy = gatePlacement(ANSWERED, BAND, { arrive: false }, GAP);
  assert.ok(inBand(ANSWERED.title, BAND, dy) && inBand(ANSWERED.first, BAND, dy), `title and first line after scrolling ${dy}`);
});
