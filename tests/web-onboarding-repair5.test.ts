// DP03.3 repair r5 — the gate's first impression. M1: what 04 shows when it arrives and after an answer (gatePlacement,
// stage.ts): the chip → [연결하기] when it fits, else the title and the trust block over the rest, and the id field's row
// (label and field) never half under the top bar. M2: the dock does not say the gate's title and first line again
// while that title is on screen (gateDockWords' titleSeen; off screen at 390 it still does, R10). The browser half is
// check-onboarding.mjs group r5 (R5A–R5C); the section's data-presentation hook is tests/web-student-connect.test.ts.
import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_CAPABILITIES } from "../apps/web/src/core/live-model.js";
import { gateView } from "../apps/web/src/core/onboarding/flow.js";
import { gateDockWords } from "../apps/web/src/core/onboarding/gate.js";
import { gatePlacement, type GateParts } from "../apps/web/src/core/onboarding/stage.js";
import type { StudentConnectionView } from "../apps/web/src/core/types.js";

const UNCONNECTED: StudentConnectionView = { state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: null };
const refused = () => gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES,
  { submission: { pending: false, answer: { state: "failed", verification: { status: "rejected", reason: null } } }, requested: false });

/** The signed-out gate as 1440 900 laid it out at fe425922 (r5 probe, option c): the chip at 230 after 00 바로 연결. */
const at = (shift: number, p: GateParts): GateParts => {
  const s = (e: readonly [number, number] | null) => e && [e[0] + shift, e[1] + shift] as const;
  return { head: s(p.head)!, title: s(p.title)!, first: s(p.first), trust: s(p.trust), field: s(p.field), row: s(p.row), cell: s(p.cell)! };
};
const WIDE: GateParts = { head: [230, 254], title: [264, 294], first: [300, 322], trust: [376, 400], field: [638, 703], row: [800, 840], cell: [214, 860] };
const WIDE_BAND = [68, 758] as const;
/** 390 844 (the dock folded to its button row while the gate's field has focus). */
const NARROW: GateParts = { head: [0, 24], title: [32, 57], first: [61, 118], trust: [170, 196], field: [566, 631], row: [724, 768], cell: [-12, 784] };
const NARROW_BAND = [64, 699] as const;
const inBand = (e: readonly [number, number] | null, band: readonly [number, number], dy: number) => !!e && e[0] - dy >= band[0] && e[1] - dy <= band[1];

test("M1 arrival over 640px: the whole gate from its chip to [연결하기] when it fits, brought in the nearest way", () => {
  const dy = gatePlacement(WIDE, WIDE_BAND, { arrive: true, wide: true });
  for (const k of ["head", "title", "trust", "field", "row"] as const) assert.ok(inBand(WIDE[k], WIDE_BAND, dy), `${k} in the band after scrolling ${dy}`);
  assert.equal(dy, 840 - 758, "the nearest way: the [연결하기] row lands on the band's bottom");
  // scrolled past it (a reload at the gate, a student who scrolled): it comes back down to the chip
  const back = gatePlacement(at(-500, WIDE), WIDE_BAND, { arrive: true, wide: true });
  assert.ok(inBand(at(-500, WIDE).head, WIDE_BAND, back) && inBand(at(-500, WIDE).row, WIDE_BAND, back));
});

test("M1 arrival over 640px in a short window: the trust block and the id row win over the intro lines; never half a row", () => {
  const band = [68, 420] as const; // chip → id row is 473px: too tall; title → id row too
  const dy = gatePlacement(WIDE, band, { arrive: true, wide: true });
  assert.ok(inBand(WIDE.trust, band, dy) && inBand(WIDE.field, band, dy), `trust ${WIDE.trust} and the id row ${WIDE.field} in ${band} after ${dy}`);
});

test("M1 arrival at 390: the title and the trust block's start (and the id row when it fits under them), never the form first", () => {
  const dy = gatePlacement(NARROW, NARROW_BAND, { arrive: true, wide: false });
  assert.ok(inBand(NARROW.title, NARROW_BAND, dy), "the title is in view");
  assert.ok(inBand(NARROW.trust, NARROW_BAND, dy), "the trust block starts in view");
  assert.ok(!inBand(NARROW.row, NARROW_BAND, dy), "[연결하기] waits under the dock until the student touches the form (keepForm)");
  assert.ok(inBand(NARROW.field, NARROW_BAND, dy), "title → id row fits here (599 ≤ 635): the id row too");
  // a shorter 390 window: still the title and the trust block's start, not the trust-and-field window of the wide rule
  const short = [64, 300] as const, d2 = gatePlacement(NARROW, short, { arrive: true, wide: false });
  assert.ok(inBand(NARROW.title, short, d2) && inBand(NARROW.trust, short, d2), `title and trust start in ${short} after ${d2}`);
});

test("M1: a window that fits only without the comfort gaps is centred in the band — more of the gate wins over margins", () => {
  // 390 after a refusal (r5 probe): title 97–122 → [연결하기] row 693–737 is 640px; the band 52–715 is 663 (635 with gaps)
  const p: GateParts = { head: [65, 89], title: [97, 122], first: [126, 164], trust: [195, 221], field: [536, 601], row: [693, 737], cell: [53, 753] };
  const band = [52, 715] as const, dy = gatePlacement(p, band, { arrive: false, wide: false }, [12, 16]);
  assert.ok(inBand(p.title, band, dy) && inBand(p.row, band, dy), `title and [연결하기] both in ${band} after ${dy}`);
  assert.ok(Math.abs((p.title[0] - dy - band[0]) - (band[1] - (p.row![1] - dy))) <= 1, "centred: the slack split above and below");
  // with room for the gaps it keeps them (nearest inside the band less the gaps)
  const roomy = [0, 900] as const, d2 = gatePlacement(at(-200, p), roomy, { arrive: false, wide: false }, [12, 16]);
  assert.equal(at(-200, p).head[0] - d2, 12, "the chip lands 12px under the top bar");
});

test("M1 after an answer: the new title and its first line, with the id row when both fit; never the trust-over-title window", () => {
  const dy = gatePlacement(at(-400, NARROW), NARROW_BAND, { arrive: false, wide: false });
  const p = at(-400, NARROW);
  assert.ok(inBand(p.title, NARROW_BAND, dy) && inBand(p.first, NARROW_BAND, dy) && inBand(p.field, NARROW_BAND, dy), `after ${dy}`);
  const band = [68, 420] as const, d2 = gatePlacement(WIDE, band, { arrive: false, wide: true });
  assert.ok(inBand(WIDE.title, band, d2) && inBand(WIDE.first, band, d2), "a short wide window keeps the title and its first line, not trust + field");
});

test("M1 no form (checking, the preview, [첫 읽기 시작]): the cell when it fits, else its title and first line", () => {
  const p: GateParts = { ...WIDE, field: null, row: null, trust: null, cell: [214, 600] };
  const dy = gatePlacement(at(300, p), WIDE_BAND, { arrive: true, wide: true });
  assert.ok(inBand(at(300, p).cell, WIDE_BAND, dy));
  const tall: GateParts = { ...p, cell: [214, 1400] }, d2 = gatePlacement(tall, WIDE_BAND, { arrive: false, wide: true });
  assert.ok(inBand(tall.title, WIDE_BAND, d2) && inBand(tall.first, WIDE_BAND, d2));
});

test("M2: once an answer drives the gate, the dock says the gate's title and first line only while that title is off screen", () => {
  const v = refused(), first = v.lines.find(l => !l.aux && !l.trust)!.text;
  const seen = gateDockWords(v, "live", true);
  assert.notEqual(seen.title, v.title, "beside the gate's own title the dock does not say it again");
  assert.ok(!seen.desc.includes(first) && !seen.title.includes(first), "nor its first line");
  assert.equal(seen.title, "학교 계정 연결", "it names the step");
  assert.deepEqual([seen.primary, seen.command, seen.word, seen.pose], ["나중에 연결", "later", v.word, v.pose], "its one button and status word stay");
  const off = gateDockWords(v, "live", false);
  assert.deepEqual([off.title, off.desc], [v.title, first], "390 scrolled to the form: the dock summarises the answer (R10)");
  const entry = gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES);
  assert.deepEqual(gateDockWords(entry, "live", true), gateDockWords(entry, "live", false), "on the way in the dock frames the step either way");
});
