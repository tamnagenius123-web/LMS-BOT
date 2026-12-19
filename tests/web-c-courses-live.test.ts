// Option C's live 과목 (the 1440 E2E's finding #6 on d961b52, and the live-vs-preview pass): the reason row's 설정 열기
// stretched across a row of its own whenever 다시 확인 sat beside it; a page without a timetable said nothing about what
// it would show; and each course card said its state three times (tag, big numeral, caption '공지 수집 전 · 새 항목 모름').
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import type { StudentConnectionView, StudentOverview, ViewModel } from "../apps/web/src/core/types.js";
import { cardNote } from "../apps/web/src/options/c/today-words.js";

const NOW = new Date("2026-09-15T01:00:00Z");
const A = "test-2026-2:TST1001:01", B = "test-2026-2:TST1002:01", C = "test-2026-2:TST1003:01";
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [
  { id: A, name: "테스트 과목 A", schedule: "월 1-2", room: null },
  { id: B, name: "테스트 과목 B", schedule: null, room: null },
  { id: C, name: "테스트 과목 C", schedule: null, room: null },
] };
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "test-student", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null, ...patch,
});
const vmOf = (patch: Partial<LiveModelInput> = {}): ViewModel =>
  buildLiveViewModel({ overview: READY, connection: view(), now: NOW, state: liveInitialState(), analyses: new Map(), ...patch });
const SNAP = { tenantId: "app:test", artifactId: "round", revisionId: "1" };

test("a card says nothing its tag and numeral already say: before a round it ends at its rows", () => {
  const vm = vmOf(), c = vm.courses[0]!;
  assert.equal(c.statusWord, "공지 수집 전");
  assert.match(c.caption, /공지 수집 전 · 새 항목 모름/, "core's caption repeats both");
  assert.equal(cardNote(c), "");
});

test("a card keeps what only its caption knows: 변경 n개, a fault, the retained round", () => {
  const later = vmOf({ connection: view({ collection: { status: "committed", reason: null, result: {
    roundId: "r2", sequence: 2, baselineRoundId: "r1", snapshotRef: SNAP, status: "partial",
    courses: [{ courseKey: A, status: "collected", added: 3, changed: 1 }, { courseKey: B, status: "failed", fault: "source_unavailable" },
      { courseKey: C, status: "collected", added: 0, changed: 0 }] } } }) });
  const [a, b, c] = later.courses;
  assert.equal(a!.newCount, 3);
  assert.equal(cardNote(a!), "변경 1개");
  assert.equal(cardNote(b!), "학교 자료에 접근하지 못했어요");
  assert.equal(cardNote(c!), "변경 0개");
  const kept = vmOf({ connection: view({ collection: { status: "blocked", reason: "학교 서버가 응답하지 않았어요", result: {
    roundId: "r1", sequence: 1, snapshotRef: SNAP, status: "collected", courses: [{ courseKey: A, status: "collected" }] } } }) });
  assert.match(cardNote(kept.courses[0]!), /^이전 수집 결과/);
});

test("the courses view draws the note only when there is one, and guides a page without a timetable", () => {
  const source = readFileSync("apps/web/src/options/c/courses.ts", "utf8");
  assert.doesNotMatch(source, /esc\(c\.caption\)/, "never core's full caption on a card");
  assert.match(source, /cardNote\(c\)/);
  assert.match(source, /c-courses-empty/);
  assert.match(source, /시간표를 읽으면 과목마다 카드가 생겨요/);
});

test("the reason row's keys keep their own width beside the words (no full-width 설정 열기)", () => {
  const css = readFileSync("apps/web/src/options/c/style.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const body = /\.row\.unknown\.live-gap \{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(body, /grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(body, /grid-auto-flow: column/);
  assert.match(body, /grid-auto-columns: auto/);
});
