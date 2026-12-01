// DP03.3 repair round 3, lane C — 00 and the beats' first impression. The pure half here: the skip button says what it
// skips (C3), the dock's bar names its last cell the way the counter counts (C2), and 03's number tiles share one
// padding and split a D-n into its letter and its digits (C6). The browser half (C1 identity at 390, C4 the proof
// card's row, C5 the toast's place, and C2/C6 as drawn) is check-onboarding.mjs group r3c.
import assert from "node:assert/strict";
import test from "node:test";
import { EXAMPLE } from "../apps/web/src/core/onboarding/example.js";
import { dockProgress, freshRecord } from "../apps/web/src/core/onboarding/flow.js";
import { ARRIVE, arriveStrings } from "../apps/web/src/core/onboarding/stage-arrive.js";
import { lcdCells, tileParts } from "../apps/web/src/core/onboarding/stage-beats.js";
import { STAGE_WORDS, stageStrings } from "../apps/web/src/core/onboarding/stage.js";
import type { OnboardingRecord } from "../apps/web/src/core/types.js";

const rec = (patch: Partial<OnboardingRecord> = {}): OnboardingRecord => ({ ...freshRecord(1), ...patch });

test("C3: 00's skip names what it skips (not a bare 건너뛰기), and it is part of 00's corpus", () => {
  assert.notEqual(ARRIVE.skip, "건너뛰기");
  assert.match(ARRIVE.skip, /^안내 건너뛰기$/);
  assert.ok(arriveStrings().includes(ARRIVE.skip));
});

test("C2: the bar's last cell is named 연결, and the counter's denominator is the cells before it", () => {
  assert.equal(STAGE_WORDS.barLast, "연결");
  assert.ok(stageStrings().includes(STAGE_WORDS.barLast));
  for (const step of ["body", "video", "board"] as const) {
    const p = dockProgress(rec({ step }));
    const den = Number(/\/(\d)/.exec(p.chip ?? "")?.[1]);
    assert.equal(p.cells.length - 1, den, `${step}: ${p.chip} over ${p.cells.length} cells`);
  }
});

test("C6: 03's numeric tiles share one padding; a D-n tile splits into its letter and its digits", () => {
  for (const pick of [null, "this-week", "next-week"] as const) {
    const nums = lcdCells(pick).map(c => c.value).filter(v => /^\d+$/.test(v));
    const padded = nums.filter(v => /^0\d/.test(v)).length;
    assert.ok(padded === 0 || padded === nums.length, `${pick}: ${nums.join(" ")}`);
  }
  assert.equal(EXAMPLE.summary.lcd[0].value, "2", "the summary's title says 2건: the tile says the same number");
  assert.deepEqual(tileParts("D-8"), { lead: "D-", rest: "8" });
  assert.deepEqual(tileParts("D-1"), { lead: "D-", rest: "1" });
  assert.deepEqual(tileParts("2"), { lead: "", rest: "2" });
  assert.deepEqual(tileParts("후보"), { lead: "", rest: "후보" });
});
