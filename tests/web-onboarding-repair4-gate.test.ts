// DP03.3 repair r4 — the page's one gate memory (gate-sheet.ts createGateMemory, made once in context.ts and handed to
// the stage's gate and the standalone sheet), driven through the real module (tests/onboarding-gate-page.ts):
// gate-1: the first read belongs to one connection (연결 해제, a new submit or a phase with no verified session ends it);
// gate-2: a collect the section sent counts wherever the first read was the way on, even one no gate saw in flight;
// gate-3: a first read one gate sent is what the other gate says (one memory, opened() keeps it);
// gate-6: the section's own retry running is said as such, never '다시 시도는 아래 …' with ② 막힘;
// gate-7: painting (view()) changes nothing.
// The browser half is check-onboarding.mjs group gate4.
import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_CAPABILITIES } from "../apps/web/src/core/live-model.js";
import { gateView } from "../apps/web/src/core/onboarding/flow.js";
import type { LiveSnapshot, StudentConnectionView } from "../apps/web/src/core/types.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import {
  AWAITING, CHECKING, connectionView, consent, DOWN, gatePage, NOT_STARTED, PENDING, SIGNED_OUT, VERIFIED,
} from "./onboarding-gate-page.js";

const MISSED = "첫 읽기가 시작되지 않았어요", OFFERED = "학교 로그인을 확인했어요", ASKING = "첫 읽기를 요청하고 있어요";
const OTHER_NOT_STARTED: LiveSnapshot = { connection: connectionView({ loginId: "other-student" }), overview: AWAITING };
const ROUND = (status: StudentCollectionResult["status"], courses: StudentCollectionResult["courses"]) => ({
  roundId: "test-round", sequence: 1, snapshotRef: { tenantId: "app:test", artifactId: "test/round", revisionId: "1" }, status, courses,
}) as StudentCollectionResult;
const BLOCKED: LiveSnapshot = { connection: connectionView({ collection: { status: "blocked", reason: "수집 서비스와 현재 로그인 연결을 확인할 수 없어요. 잠시 후 다시 시도해 주세요." } }), overview: AWAITING };
const COMMITTED: LiveSnapshot = { connection: connectionView({ collection: { status: "committed", reason: null, result: ROUND("collected", [{ courseKey: "t:1", status: "collected" }]) } }),
  overview: { status: "ready", updatedAt: null, courses: [{ id: "t:1", name: "테스트 과목 A", schedule: "월 1-2", room: null }] } };

/** A verified + not_started connection whose first read was answered without going through (503, reads still fine). */
function missedPage() {
  const p = gatePage();
  p.memory.opened();
  p.at(CHECKING, PENDING);
  p.at(CHECKING, VERIFIED);
  assert.equal(p.at(NOT_STARTED).title, OFFERED);
  assert.equal(p.memory.firstRead(), true);
  p.answered();
  p.at(CHECKING);
  const missed = p.at(NOT_STARTED);
  assert.equal(missed.title, MISSED, "the request was answered and the server still says not_started");
  return p;
}

test("gate-1: after a missed first read, 연결 해제 and a fresh connection — the new account is offered its first read with the consent line", () => {
  const p = missedPage();
  // 연결 해제: the section clears its submission and calls onChanging (the source clears), then the answer, then signed-out.
  p.at(CHECKING, null);
  const out = p.at(SIGNED_OUT);
  assert.equal(out.title, "이제 내 수업으로 채워 볼까요?");
  // A new verified submit for another account: nothing was ever asked for it.
  p.at(CHECKING, PENDING);
  p.at(CHECKING, VERIFIED);
  const fresh = p.at(OTHER_NOT_STARTED);
  assert.equal(fresh.title, OFFERED, "never «첫 읽기가 시작되지 않았어요» for a request this account never made");
  assert.ok(consent(fresh), "the consent line comes back for a fresh account");
  assert.equal(fresh.primary?.action, "first-read");
  assert.equal(p.w.posts, 1, "nothing was sent by itself");
});

test("gate-1: a phase with no verified session ends the first read too (another tab disconnected and connected again)", () => {
  const p = missedPage();
  p.at(CHECKING);
  assert.equal(p.at(SIGNED_OUT).title, "이제 내 수업으로 채워 볼까요?");
  p.at(CHECKING);
  const again = p.at(NOT_STARTED);
  assert.equal(again.title, OFFERED);
  assert.ok(consent(again));
});

test("gate-1: a new submit ends it as well, whatever answers after it", () => {
  const p = missedPage();
  p.at(CHECKING, PENDING);
  p.at(CHECKING, VERIFIED);
  const fresh = p.at(NOT_STARTED);
  assert.equal(fresh.title, OFFERED);
  assert.ok(consent(fresh));
});

test("gate-1 bounds: the same connection keeps 'missed' through re-reads and a transient server-unavailable", () => {
  const p = missedPage();
  p.at(CHECKING);
  assert.equal(p.at(DOWN).title, "연결 상태를 확인하지 못했어요");
  p.at(CHECKING);
  const back = p.at(NOT_STARTED);
  assert.equal(back.title, MISSED, "no account change: the request it made still did not go through");
  assert.ok(!consent(back));
  // Once the server says the collection started (another tab, a later read), nothing is missed any more.
  const done = p.at(COMMITTED);
  assert.notEqual(done.title, MISSED);
  p.at(CHECKING);
  assert.notEqual(p.at(NOT_STARTED).title, MISSED, "'missed' was left behind, not parked");
});

test("gate-2: the section's own [수집 시작] while the gate still reads the connection after a verified answer is the first read", () => {
  for (const painted of [true, false]) {
    const p = gatePage();
    p.memory.opened();
    p.at(CHECKING, PENDING);
    const bridge = p.at(CHECKING, VERIFIED);
    assert.equal(bridge.primary, null, "the answer bridges the phase: no [첫 읽기 시작] yet");
    assert.equal(p.sectionCollect(), true);
    if (painted) {
      const running = p.memory.view();
      assert.equal(running.title, ASKING, "while it runs the gate says what runs");
      assert.ok(!consent(running) && running.primary === null);
    }
    // Answered at once (503 or 403): the source clears and reads again; the server still says not_started.
    p.answered();
    p.at(CHECKING);
    const settled = p.at(NOT_STARTED);
    assert.equal(settled.title, MISSED, `a request went out (gate painted in flight: ${painted})`);
    assert.ok(!consent(settled), "never back to '누르기 전에는' once a request went out");
    assert.equal(p.w.posts, 1);
  }
});

test("gate-2: a [수집 시작] pressed while no gate was open (on 설정) is known to the gate opened after it", () => {
  const p = gatePage(NOT_STARTED);
  p.quietly(NOT_STARTED);
  assert.equal(p.sectionCollect(), true);
  p.answered();
  p.quietly(CHECKING);
  p.quietly(NOT_STARTED);
  p.memory.opened();
  const v = p.memory.view();
  assert.equal(v.title, MISSED);
  assert.ok(!consent(v));
});

test("gate-3: one memory for both gates — a first read the stage sent and lost is what the sheet opened after it says", () => {
  const p = missedPage();          // the stage's 04 (opened once in missedPage)
  p.memory.opened();               // [오늘로 가기], then today's needs button opens the sheet
  const sheet = p.memory.view();
  assert.equal(sheet.title, MISSED, "the sheet knows the request the stage sent");
  assert.ok(!consent(sheet));
  assert.equal(p.memory.firstRead(), true, "and asks again only on the student's click");
  assert.equal(p.w.posts, 2);
});

test("gate-6: the section's own [수집 다시 시도] running — the gate says it is asking again, never '다시 시도는 아래 …' with ② 막힘", () => {
  const p = gatePage(BLOCKED);
  p.memory.opened();
  const blocked = p.at(BLOCKED);
  assert.equal(blocked.title, "읽기가 막혔어요");
  assert.equal(p.sectionCollect(), true);
  const running = p.memory.view();
  assert.equal(running.title, "다시 읽기를 요청하고 있어요");
  assert.ok(running.lines.every(l => !l.text.includes("다시 시도는 아래")), "no stale pointer at the button that is already running");
  assert.equal(running.steps[1]?.state, "run", "② 요청 중, not 막힘");
  assert.equal(running.primary, null);
  assert.equal(running.exit?.label, "오늘로 가기");
  // Answered: a re-read, not a first read — the gate never says '첫 읽기' about it; then the server's own state speaks.
  p.answered();
  assert.notEqual(p.at(CHECKING).title, ASKING);
  assert.equal(p.at(BLOCKED).title, "읽기가 막혔어요", "blocked again: the server's own word");
  assert.equal(p.sectionCollect(), true);
  p.answered();
  p.at(CHECKING);
  assert.equal(p.at(COMMITTED).title, "내 시간표를 찾았어요");
});

test("gate-6: every view whose way on is the section's own retry says the retry is running (decision 3: only what the section says)", () => {
  const caps = LIVE_CAPABILITIES, at = { submission: null, requested: false, collecting: true };
  const failed: StudentConnectionView["collection"] = { status: "committed", reason: null,
    result: ROUND("partial", [{ courseKey: "t:1", status: "collected" }, { courseKey: "t:2", status: "failed", fault: "source_unavailable" }]) };
  for (const c of [BLOCKED.connection as StudentConnectionView, connectionView({ collection: failed }), connectionView({ collection: { status: "committed", reason: null } })]) {
    const still = gateView("verified", c, AWAITING, caps, { ...at, collecting: false }), running = gateView("verified", c, AWAITING, caps, at);
    assert.notEqual(still.title, "다시 읽기를 요청하고 있어요");
    assert.equal(running.title, "다시 읽기를 요청하고 있어요", `${c.collection.status} → running while the section's collect is in flight`);
  }
  // Nowhere else: a found timetable stays found, and the first read keeps its own words.
  assert.equal(gateView("verified", COMMITTED.connection, COMMITTED.overview, caps, at).title, "내 시간표를 찾았어요");
  assert.equal(gateView("verified", connectionView(), AWAITING, caps, { ...at, requested: true }).title, ASKING);
});

test("gate-7: painting changes nothing — the same live changes end in the same view whether or not a gate painted between them", () => {
  const run = (paint: boolean) => {
    const p = gatePage();
    p.memory.opened();
    const step = (act: () => void) => { act(); if (paint) p.memory.view(); };
    step(() => p.quietly(CHECKING, PENDING));
    step(() => p.quietly(CHECKING, VERIFIED));
    step(() => p.quietly(NOT_STARTED));
    step(() => { p.sectionCollect(); });          // the section's own [수집 시작]: no live change
    step(() => { p.answered(); p.quietly(CHECKING); });
    step(() => p.quietly(NOT_STARTED));
    return p.memory.view();
  };
  const painted = run(true), unpainted = run(false);
  assert.deepEqual(unpainted, painted, "a gate that was closed (or never repainted) ends where an open one does");
  assert.equal(painted.title, MISSED);
});
