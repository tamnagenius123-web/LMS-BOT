// DP03.3 repair round 3, lane D — the connection gate 04's own copy (gateView, shared by the stage gate and the
// standalone sheet): D3 the trust block names 설정 · 학생 계정 only as a place that exists once connected, D5 a refused
// login says in plain words what the school's answer means and never repeats the section's reason line, D6 no time
// word on what is not ready, D8 the signed-out intro in fewer lines with the same facts. The browser half (D1 the
// preview gate's button, D2 the form's buttons above the dock, D7 the section's unconnected intro inside the gate) is
// check-onboarding.mjs group gate3 and the lane's probe.
import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_CAPABILITIES } from "../apps/web/src/core/live-model.js";
import { gateView, previewGateView, TRUST, type GateView } from "../apps/web/src/core/onboarding/flow.js";
import type { ConnectionSubmission, LivePhase, StudentConnectionView } from "../apps/web/src/core/types.js";

const REASON = "아이디 또는 비밀번호가 올바르지 않습니다.";
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: null, ...patch,
});
const UNCONNECTED = view({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null } });
const refusedAnswer = (reason: string | null): ConnectionSubmission =>
  ({ pending: false, answer: { state: "failed", verification: { status: "rejected", reason } } });
const textOf = (v: GateView) => [v.title, v.word, v.primary?.label ?? "", v.exit?.label ?? "", ...v.lines.map(l => l.text), ...v.steps.flatMap(s => [s.label, s.note])].join("\n");
const signedOut = () => gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES);

test("D3: the trust block says 설정 · 학생 계정's [연결 해제] is there once connected, not as a place the student can open now", () => {
  const t = TRUST.join("\n");
  assert.match(t, /연결한 뒤에는 설정 · 학생 계정의 \[연결 해제\]로 언제든 지울 수 있어요/);
  assert.doesNotMatch(t, /않아요 · 설정 · 학생 계정/, "no bare pointer to a settings entry that does not exist while signed out");
  assert.equal(signedOut().lines.filter(l => l.trust)[0]!.text, t, "the gate carries TRUST as is");
});

test("D4: the trust block's facts stay as verified (no decrypt-for-login clause: no bound code decrypts the password to log in)", () => {
  const t = TRUST.join("\n");
  assert.match(t, /확인되면 서버의 키로 암호화해 보관하고, 확인되지 않으면 아무것도 저장하지 않아요/);
  assert.doesNotMatch(t, /풀어서|복호화/);
});

test("D5: a refused login says what the school's answer means, once, and never repeats the section's reason line", () => {
  const views: [string, GateView][] = [];
  for (const reason of [null, REASON]) {
    views.push([`stored rejected reason=${reason}`, gateView("rejected", view({ state: "failed", verification: { status: "rejected", reason } }), null, LIVE_CAPABILITIES)]);
    for (const phase of ["signed-out", "checking", "server-unavailable"] as const satisfies readonly LivePhase[])
      views.push([`${phase} + refused answer reason=${reason}`, gateView(phase, phase === "signed-out" ? UNCONNECTED : null, null, LIVE_CAPABILITIES,
        { submission: refusedAnswer(reason), requested: false })]);
  }
  for (const [label, v] of views) {
    assert.equal(v.title, "학교 로그인이 거부됐어요", label);
    const text = textOf(v);
    assert.doesNotMatch(text, /거부 사유가 전달되지 않았어요/, `${label}: the section's own fallback line is not repeated by the gate`);
    assert.ok(!v.lines.some(l => l.text === REASON), `${label}: the section already shows the school's words verbatim; the gate adds nothing behind 자세히`);
    assert.match(text, /학교가 이 아이디와 비밀번호로는 로그인을 받지 않았어요/, `${label}: what 'rejected' means, in plain words`);
    assert.match(text, /아이디와 비밀번호를 다시 확인해 주세요/, label);
    assert.match(text, /저장되지 않았어요|아무것도 읽지 않아요/, `${label}: what did not happen stays said`);
    assert.equal(v.form, true, label);
  }
});

test("D6: what is not ready is '준비 중' with no time word", () => {
  const phases: GateView[] = [signedOut(),
    gateView("verified", view(), { status: "awaiting_collection" }, LIVE_CAPABILITIES),
    gateView("verified", view({ collection: { status: "committed", reason: null } }), { status: "ready", courses: [], updatedAt: null }, LIVE_CAPABILITIES),
    previewGateView(LIVE_CAPABILITIES)];
  for (const v of phases) assert.doesNotMatch(textOf(v), /곧|조만간|머지않아/, v.title);
  // DP04.42: the deadline candidates are read now; nothing in the first read is left 준비 중.
  assert.match(textOf(signedOut()), /^첫 읽기로 보이는 것 · 내 시간표\(과목·요일·교시\) · 공지 본문 · 마감 날짜 후보\(확인 전\)$/m);
  assert.doesNotMatch(textOf(signedOut()), /^준비 중/m);
  assert.doesNotMatch(textOf(signedOut()), /^준비 중[^\n]*공지/m);
});

test("D8: the signed-out intro before the form is two lines with every fact kept (DP04.42: no 준비 중 line left)", () => {
  const intro = signedOut().lines.filter(l => !l.trust && !l.aux).map(l => l.text);
  assert.equal(intro.length, 2, intro.join(" | "));
  const all = intro.join("\n");
  for (const fact of [/연결은 학교 로그인만 확인해요/, /\[첫 읽기 시작\]/, /누르기 전에는 읽지 않아요/, /과제 제출은 하지 않아요/,
    /^첫 읽기로 보이는 것 · 내 시간표\(과목·요일·교시\) · 공지 본문 · 마감 날짜 후보\(확인 전\)$/m]) assert.match(all, fact);
  assert.doesNotMatch(all, /^준비 중[^\n]*공지/m);
});
