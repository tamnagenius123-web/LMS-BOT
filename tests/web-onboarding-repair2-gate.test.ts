// DP03.3 repair r2 — one gate memory for the stage's gate (gate.ts) and the standalone sheet (gate-sheet.ts): the U2
// truth fixes (truth-4 / ux-1: the section's own 수집 시작 is the first read; code-1: a verified answer never outlives
// the server's own later answer) reach both, and code-2: a gate that opens never replays an answer given before it opened
// as if it were current. The browser half is check-onboarding.mjs group gate2 (O8 d, e, f).
import assert from "node:assert/strict";
import test from "node:test";
import { CHECKING, consent, gatePage, NOT_STARTED, PENDING, SIGNED_OUT, UNVERIFIED, VERIFIED } from "./onboarding-gate-page.js";

test("truth-4 / ux-1 at the stage gate: the section's own [수집 시작] while the gate offers the first read is that first read", () => {
  const p = gatePage();
  p.memory.opened();
  p.at(CHECKING, PENDING);
  p.at(CHECKING, VERIFIED);
  const offered = p.at(NOT_STARTED);
  assert.equal(offered.title, "학교 로그인을 확인했어요");
  assert.ok(consent(offered) && offered.primary?.action === "first-read", "before anything is sent: the consent line and [첫 읽기 시작]");
  // The section's own 수집 시작: no snapshot changes, the gate repaints after the click.
  assert.equal(p.w.posts, 0);
  assert.equal(p.sectionCollect(), true);
  const running = p.memory.view();
  assert.equal(running.title, "첫 읽기를 요청하고 있어요");
  assert.ok(!consent(running) && running.primary === null, "while it runs: no consent line, no [첫 읽기 시작]");
  assert.equal(p.memory.firstRead(), false, "a click that reached [첫 읽기 시작] now would send nothing");
  assert.equal(p.w.posts, 1, "one collect POST in all");
  // The answer: the source clears and re-reads; the server still says not_started, so the read did not go through.
  p.answered();
  p.at(CHECKING);
  // The section is idle again and the re-read is still out: only the memory (the first read is being answered) can
  // refuse a click on [첫 읽기 시작] now (repair r6, checks-3).
  assert.equal(p.w.busy, false);
  assert.equal(p.memory.firstRead(), false, "while the first read's answer is read again, a click sends nothing");
  assert.equal(p.w.posts, 1, "still one collect POST");
  const missed = p.at(NOT_STARTED);
  assert.equal(missed.title, "첫 읽기가 시작되지 않았어요", "never back to '누르기 전에는' once a request went out");
  assert.ok(!consent(missed));
});

test("code-1 at the stage gate: a verified answer, then 503 for the collect and every read — the gate leaves '학교 로그인을 확인했어요'", () => {
  const p = gatePage();
  p.memory.opened();
  p.at(CHECKING, PENDING);
  assert.equal(p.at(CHECKING, VERIFIED).title, "학교 로그인을 확인했어요", "the answer bridges the phase while it catches up");
  assert.equal(p.at(NOT_STARTED).primary?.action, "first-read");
  assert.equal(p.memory.firstRead(), true, "the student's click sends the first read");
  assert.equal(p.w.posts, 1);
  p.answered();                                   // 503
  const reread = p.at(CHECKING);                  // onChanged: the source clears and re-reads
  assert.notEqual(reread.title, "학교 로그인을 확인했어요");
  const down = p.at({ connection: "unavailable", overview: null });
  assert.equal(down.title, "연결 상태를 확인하지 못했어요");
  assert.notEqual(down.steps[0]?.state, "done", "① is not 확인됨 when the server could not be read");
  assert.equal(p.w.posts, 1, "nothing is sent again by itself");
});

test("code-2: a gate that opens paints the current connection, never an answer given before it opened", () => {
  const p = gatePage();
  // The attempt, answered while a gate was open: its verdict is the news.
  p.memory.opened();
  p.at(CHECKING, PENDING);
  p.at(CHECKING, UNVERIFIED);
  const verdict = p.at(SIGNED_OUT);
  assert.equal(verdict.title, "지금은 학교 로그인을 확인할 수 없어요");
  assert.equal(verdict.form, false);
  // The gate closes ([오늘로 가기]) and opens again: the server still says unconnected, so the form is the way on.
  p.memory.opened();
  const again = p.memory.view();
  assert.equal(again.title, "이제 내 수업으로 채워 볼까요?");
  assert.equal(again.form, true, "the form opens again");
  assert.equal(p.at(SIGNED_OUT).title, again.title, "a later snapshot does not bring the old verdict back");
  // A new attempt in this opening is answered here again.
  assert.equal(p.at(CHECKING, PENDING).title, "학교 로그인을 확인하고 있어요");
  p.at(CHECKING, UNVERIFIED);
  assert.equal(p.at(SIGNED_OUT).title, "지금은 학교 로그인을 확인할 수 없어요");
});

test("code-2: a submit still in flight when the gate opens is this opening's, and its answer shows", () => {
  const p = gatePage();
  p.at(CHECKING, PENDING);
  p.memory.opened();
  p.at(CHECKING, UNVERIFIED);
  assert.equal(p.at(SIGNED_OUT).title, "지금은 학교 로그인을 확인할 수 없어요");
});

test("first read: one click, one POST — none while the section is busy, none twice", () => {
  const p = gatePage();
  p.memory.opened();
  p.at(NOT_STARTED);
  p.w.busy = true;                                 // another request of the section (a re-read) is in flight
  assert.equal(p.memory.firstRead(), false);
  assert.equal(p.w.posts, 0, "collect() refused: nothing sent");
  assert.equal(p.memory.view().primary?.action, "first-read", "still offered: nothing was asked");
  p.w.busy = false;
  assert.equal(p.memory.firstRead(), true);
  // The section is idle again with no live change yet, so the memory still says sent: only the memory can refuse the
  // second click (repair r6, checks-3; before, the busy fake section refused it whatever the memory said).
  p.answered();
  assert.equal(p.w.busy, false);
  assert.equal(p.memory.firstRead(), false, "already asked");
  assert.equal(p.w.posts, 1);
});
