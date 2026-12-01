// DP03.3 repair r6 (the UX re-audit): while a gate holds the connection section, its id field (the one the gate's form
// focuses first) is described by the gate's trust line, so a screen reader says who runs the site and what happens to
// the password when focus lands there. Additive and given back with the section: the section's own markup outside the
// gate is unchanged. The browser half (the description Chromium computes, the stage's 04 cell and the sheet, the field
// home after a landing or a close) is check-onboarding O13 in groups gate and gate2.
import assert from "node:assert/strict";
import test from "node:test";
import { describeIdField, TRUST_LINE_ID } from "../apps/web/src/core/onboarding/gate-sheet.js";

function section(own: string | null, withField = true) {
  const attrs = new Map<string, string>(own === null ? [] : [["aria-describedby", own]]);
  const field = {
    getAttribute: (n: string) => attrs.get(n) ?? null,
    setAttribute: (n: string, v: string) => { attrs.set(n, v); },
    removeAttribute: (n: string) => { attrs.delete(n); },
  };
  const el = { querySelector: (s: string) => (withField && s === "input[name='loginId']" ? field : null) } as unknown as HTMLElement;
  return { el, describedby: () => attrs.get("aria-describedby") ?? null };
}

test("the gate's trust line describes the id field while the gate holds the section, and the field is as it was after", () => {
  const s = section(null);
  const giveBack = describeIdField(s.el, TRUST_LINE_ID.stage);
  assert.equal(s.describedby(), "lms-onb-gate-trust");
  giveBack();
  assert.equal(s.describedby(), null, "no aria-describedby left on the section's own markup");
});

test("additive: the field's own description stays, and only the gate's id is taken back", () => {
  const s = section("own-hint");
  const giveBack = describeIdField(s.el, TRUST_LINE_ID.sheet);
  assert.equal(s.describedby(), "own-hint lms-gate-trust");
  giveBack();
  assert.equal(s.describedby(), "own-hint");
});

test("one id per gate, never doubled; a section without the field is left alone", () => {
  assert.notEqual(TRUST_LINE_ID.stage, TRUST_LINE_ID.sheet);
  const s = section(null);
  const first = describeIdField(s.el, TRUST_LINE_ID.stage);
  const again = describeIdField(s.el, TRUST_LINE_ID.stage);
  assert.equal(s.describedby(), "lms-onb-gate-trust");
  again(); first();
  assert.equal(s.describedby(), null);
  const none = section(null, false);
  describeIdField(none.el, TRUST_LINE_ID.stage)();
  assert.equal(none.describedby(), null);
});
