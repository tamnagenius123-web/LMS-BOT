// DP03.3 repair r8 A — the gate's arrival at desktop heights (final audit arrival-2, checks-2). gatePlacement and
// keepForm (formKeep) agree: a window that holds the form's [연결하기] row leaves it KEEP_GAP above the band's bottom,
// so the first touch or key after the arrival moves nothing; over 640 px, when the title cannot stand with that row,
// the trust block's first line → the row comes in on arrival and the title goes wholly under the top bar; nothing the
// gate names above the window (chip, title, first line, trust line) is left as a sliver at the bar's edge; keepForm's
// own move never leaves the chip or the title as one either. The browser half is check-onboarding.mjs group r8
// (R8A–R8C; arrival-3's scroll anchoring, heading scrollIntoView and board toast are browser-only).
import assert from "node:assert/strict";
import test from "node:test";
import { formKeep, gatePlacement, type GateParts } from "../apps/web/src/core/onboarding/stage.js";

type Ext = readonly [number, number];
const GAP = [12, 16] as const; // stage.ts KEEP_GAP, REVEAL_GAP
const KEEP = 12; // stage.ts KEEP_GAP
const inBand = (e: Ext | null, band: Ext, dy: number) => !!e && e[0] - dy >= band[0] && e[1] - dy <= band[1];
/** In the band, or wholly under the top bar (2px past its edge: the parts are whole-pixel offsets, the glyphs are not). */
const whole = (e: Ext | null, band: Ext, dy: number) => !e || inBand(e, band, dy) || e[1] - dy <= band[0] - 2 + 0.5;
const at = (e: Ext | null, dy: number): Ext | null => e && [e[0] - dy, e[1] - dy];
/** keepForm's move right after the placement (the student's first touch or key). */
const firstTouch = (p: GateParts, band: Ext, dy: number) =>
  formKeep({ field: at(p.field, dy)!, row: at(p.row, dy)!, head: at(p.head, dy), title: at(p.title, dy) }, band, KEEP);

/** The signed-out gate as option c laid it out at 9378470d after 00 바로 학교 계정 연결 (offsets at scroll 0; the dock is
 *  not folded over 640 px). 1366×768 and 1280×720 lay it out alike; only the band differs. */
const DESK: GateParts = { head: [235, 259], title: [269, 299], first: [305, 327], trust: [384, 411], field: [619, 684], row: [781, 821], cell: [218, 842] };
const BAND1366 = [56, 642] as const, BAND1280 = [56, 594] as const;
const WIDE_HOW = { arrive: true, wide: true, keep: KEEP } as const;

test("arrival-2 at 1366×768: the [연결하기] row ends KEEP_GAP above the dock, so the first touch or key moves nothing", () => {
  assert.equal(DESK.row![1] - DESK.head[0], BAND1366[1] - BAND1366[0], "fixture: chip → [연결하기] is exactly the band (586px)");
  const dy = gatePlacement(DESK, BAND1366, WIDE_HOW, GAP);
  assert.ok(Math.abs(firstTouch(DESK, BAND1366, dy)) <= 1, `keepForm's first move after scrolling ${dy}: ${firstTouch(DESK, BAND1366, dy)}`);
  for (const k of ["title", "trust", "field", "row"] as const) assert.ok(inBand(DESK[k], BAND1366, dy), `${k} ${DESK[k]} in ${BAND1366} after ${dy}`);
  assert.ok(whole(DESK.head, BAND1366, dy), `the chip ${at(DESK.head, dy)} is in the band or wholly under the top bar, never half`);
});

test("arrival-2 at 1280×720: the trust line → [연결하기] row; the title and the chip wholly under the top bar; no first-touch move", () => {
  assert.ok(DESK.row![1] - DESK.title[0] + KEEP > BAND1280[1] - BAND1280[0], "fixture: title → [연결하기] (+KEEP_GAP) does not fit the band");
  const dy = gatePlacement(DESK, BAND1280, WIDE_HOW, GAP);
  assert.ok(Math.abs(firstTouch(DESK, BAND1280, dy)) <= 1, `keepForm's first move after scrolling ${dy}: ${firstTouch(DESK, BAND1280, dy)}`);
  for (const k of ["trust", "field", "row"] as const) assert.ok(inBand(DESK[k], BAND1280, dy), `${k} ${DESK[k]} in ${BAND1280} after ${dy}`);
  for (const k of ["head", "title", "first"] as const) assert.ok(whole(DESK[k], BAND1280, dy), `${k} ${at(DESK[k], dy)} is not a sliver at the top bar's edge`);
});

test("at 390 (not wide) the arrival is unchanged: title, trust line and id row; [연결하기] waits under the dock (owner decision)", () => {
  const N390: GateParts = { head: [104, 128], title: [136, 161], first: [165, 222], trust: [274, 300], field: [638, 703], row: [796, 840], cell: [91, 857] };
  const band = [52, 715] as const, dy = gatePlacement(N390, band, { arrive: true, wide: false, keep: KEEP }, GAP);
  assert.equal(dy, gatePlacement(N390, band, { arrive: true }, GAP), "the same scroll as before r8");
  for (const k of ["title", "trust", "field"] as const) assert.ok(inBand(N390[k], band, dy));
  assert.ok(!inBand(N390.row, band, dy));
});

test("1440×900 is unchanged: chip → [연결하기] fits with its gaps, brought in the nearest way", () => {
  const band = [56, 774] as const, p: GateParts = { ...DESK }; // 1440 lays the gate out as 1366 does; the band is taller
  const dy = gatePlacement(p, band, WIDE_HOW, GAP);
  assert.equal(dy, gatePlacement(p, band, { arrive: true }, GAP));
  for (const k of ["head", "title", "trust", "field", "row"] as const) assert.ok(inBand(p[k], band, dy), `${k} after ${dy}`);
});

test("a row window that fits only without the comfort gaps keeps the row KEEP_GAP (±1, keepForm's own slack) above the band's bottom", () => {
  // 390 after a refusal (repair5's case): title → [연결하기] 640px in a 663px band — centred, the row 11.5px above the dock
  const p: GateParts = { head: [65, 89], title: [97, 122], first: [126, 164], trust: [195, 221], field: [536, 601], row: [693, 737], cell: [53, 753] };
  const band = [52, 715] as const, dy = gatePlacement(p, band, { arrive: false, keep: KEEP }, GAP);
  assert.ok(inBand(p.title, band, dy) && inBand(p.row, band, dy));
  assert.ok(Math.abs(firstTouch(p, band, dy)) <= 1, `keepForm's next move: ${firstTouch(p, band, dy)}`);
  assert.equal(dy, gatePlacement(p, band, { arrive: false }, GAP), "390 after a refusal: the same scroll as before r8 (no visible change)");
  // a band 4px shorter: centring alone would leave the row 9.5px above the dock; it comes up to KEEP_GAP
  const short = [52, 711] as const, d2 = gatePlacement(p, short, { arrive: false, keep: KEEP }, GAP);
  assert.ok(Math.abs(firstTouch(p, short, d2)) <= 1, `keepForm's next move in ${short}: ${firstTouch(p, short, d2)}`);
  assert.ok(inBand(p.title, short, d2), "the title still in the band");
});

test("keepForm never leaves the chip or the title half under the top bar: on past them, or short of them when the field would go under", () => {
  // 1280×720 as 9378470d placed it (scroll 102): the first key brought [연결하기] up 137px and left the title at 30–60
  const p = { head: [133, 157], title: [167, 197], field: [517, 582], row: [679, 719] } as const;
  const dy = formKeep(p, BAND1280, KEEP);
  assert.ok(p.row[1] - dy <= BAND1280[1] - KEEP, `[연결하기] comes up (${p.row[1] - dy})`);
  assert.ok(p.field[0] - dy >= BAND1280[0] + KEEP, "the focused field's row stays clear of the top bar");
  for (const k of ["head", "title"] as const) assert.ok(whole(p[k], BAND1280, dy), `${k} ${at(p[k], dy)} after ${dy}`);
  // the field right under the title: going past the title would push the field under the top bar, so it stops short
  const q = { head: [60, 84], title: [94, 124], field: [130, 195], row: [300, 340] } as const, band = [56, 300] as const;
  const d2 = formKeep(q, band, KEEP);
  assert.ok(q.field[0] - d2 >= band[0] + KEEP, `the field's row stays clear (${q.field[0] - d2})`);
  for (const k of ["head", "title"] as const) assert.ok(whole(q[k], band, d2), `${k} ${at(q[k], d2)} after ${d2}`);
  assert.ok(d2 > 0, "it still brings the row up as far as it can");
  // an arrival that already satisfies it: no move at all
  assert.equal(formKeep({ head: [30, 54], title: [64, 94], field: [414, 479], row: [576, 616] }, BAND1366, KEEP), 0);
});

test("keepForm goes on past the chip and the title whenever the field's row stays clear, so [연결하기] keeps KEEP_GAP above the dock (r8 review r8rev-3)", () => {
  // The review's case: the full move (58) would leave the title a sliver; stopping short at 44 left the row 2px under the dock
  const p = { head: [66, 90], title: [100, 130], field: [300, 365], row: [600, 640] } as const, band = [56, 594] as const;
  const dy = formKeep(p, band, KEEP);
  assert.ok(p.row[1] - dy <= band[1] - KEEP, `[연결하기] ends ${band[1] - (p.row[1] - dy)}px above the dock after ${dy} (KEEP_GAP ${KEEP})`);
  assert.ok(p.field[0] - dy >= band[0] + KEEP, `the focused field's row stays clear (${p.field[0] - dy})`);
  for (const k of ["head", "title"] as const) assert.ok(whole(p[k], band, dy), `${k} ${at(p[k], dy)} after ${dy}`);
  // 1280×720–746 after the student wheels the stage back up and types (the review's browser case is DESK at scroll 44 in
  // 1280×732's band): wherever the row sits under the dock, the student's key brings it up with its gap, never a sliver
  for (const bottom of [594, 606, 614, 620]) {
    const b = [56, bottom] as const;
    for (let s = 0; s <= 300; s += 1) {
      const q = { head: at(DESK.head, s)!, title: at(DESK.title, s)!, field: at(DESK.field, s)!, row: at(DESK.row, s)! };
      if (q.row[1] <= b[1] - KEEP + 1 || q.field[0] < b[0] + KEEP) continue; // nothing to bring up (1px is no move), or the field's own
      const d = formKeep(q, b, KEEP), where = `band ${b} at scroll ${s}: moved ${d}`;
      assert.ok(q.row[1] - d <= b[1] - KEEP, `${where}, [연결하기] ends ${b[1] - (q.row[1] - d)}px above the dock`);
      assert.ok(q.field[0] - d >= b[0] + KEEP, `${where}, the field's row at ${q.field[0] - d}`);
      for (const k of ["head", "title"] as const) assert.ok(whole(q[k], b, d), `${where}, ${k} at ${at(q[k], d)}`);
    }
  }
});

// ---------- checks-2: the short 390 arrival after r7 ----------
/** 390 844's gate (repair5's NARROW), laid out 400px lower: the audit's 'gate below the band'. */
const N390: GateParts = { head: [0, 24], title: [32, 57], first: [61, 118], trust: [170, 196], field: [566, 631], row: [724, 768], cell: [-12, 784] };
const LOW = ((s: number): GateParts => {
  const m = (e: Ext | null) => e && [e[0] + s, e[1] + s] as const;
  return { head: m(N390.head)!, title: m(N390.title)!, first: m(N390.first), trust: m(N390.trust), field: m(N390.field), row: m(N390.row), cell: m(N390.cell)! };
})(400);

test("checks-2 at a short 390: the focused id row wins (r7 U1); the trust line joins it when trust → id row fits; never a sliver", () => {
  const short = [64, 300] as const, dy = gatePlacement(LOW, short, { arrive: true, wide: false, keep: KEEP }, GAP);
  assert.ok(inBand(LOW.field, short, dy), `the focused id row in ${short} after ${dy}`);
  for (const k of ["head", "title", "first", "trust"] as const) assert.ok(whole(LOW[k], short, dy), `${k} ${at(LOW[k], dy)} is not a sliver`);
  const mid = [64, 560] as const, d2 = gatePlacement(LOW, mid, { arrive: true, wide: false, keep: KEEP }, GAP);
  assert.ok(inBand(LOW.trust, mid, d2) && inBand(LOW.field, mid, d2), `trust → id row (461px) fits ${mid}: both in it after ${d2}`);
  for (const k of ["head", "title", "first"] as const) assert.ok(whole(LOW[k], mid, d2), `${k} ${at(LOW[k], d2)} is not a sliver`);
});

test("checks-2: no title → trust-line window — taller than the id row in every gate, it could only win where that row does not fit", () => {
  const N360: GateParts = { head: [267, 291], title: [299, 324], first: [328, 385], trust: [437, 463], field: [801, 866], row: [959, 1003], cell: [254, 1020] };
  for (const p of [DESK, N390, N360]) assert.ok(p.trust![1] - p.title[0] > p.field![1] - p.field![0], "title → trust line is taller than the id row");
  // a band shorter than the id row: the title alone at the band's top (less its gap), as before
  const tiny = [52, 100] as const;
  assert.equal(gatePlacement(N360, tiny, { arrive: true, wide: false, keep: KEEP }, GAP), N360.title[0] - (tiny[0] + GAP[0]));
});
