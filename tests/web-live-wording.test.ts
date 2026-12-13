// DP04.42: option C's live wording matches what the production gateway composes. One test per corrected claim; the
// claims that are still true are pinned so they fail once their capability lands. Inventory and decisions:
// docs/acceptance/dp04-42-live-wording.md.
import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel, LIVE_CAPABILITIES, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import { gateView, previewGateView, type GateView } from "../apps/web/src/core/onboarding/flow.js";
import { arriveToday } from "../apps/web/src/core/onboarding/stage-arrive.js";
import type { LiveConnection, StudentConnectionView, StudentOverview, ViewModel } from "../apps/web/src/core/types.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";

const NOW = new Date("2026-09-15T01:00:00Z");
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "synthetic-student-a", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null, ...patch,
});
const UNCONNECTED = view({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null } });
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [
  { id: "2026-2:CSE2010:01", name: "자료구조", schedule: "화 3-4 · 목 3-4", room: null },
  { id: "2026-2:MAT1001:02", name: "선형대수", schedule: "월 5-6", room: null },
] };
const K0 = "2026-2:CSE2010:01";
const REF = { tenantId: "app:synthetic", artifactId: "synthetic/collection/r1", revisionId: "1" };
const round = (patch: Partial<StudentCollectionResult> = {}): StudentCollectionResult =>
  ({ roundId: "r1", sequence: 1, snapshotRef: REF, status: "collected", courses: [{ courseKey: K0, status: "collected" }], ...patch });
const withRound = (result: StudentCollectionResult) => view({ collection: { status: "committed", reason: null, result } });
const live = (overview: StudentOverview | null, connection: LiveConnection, patch: Partial<LiveModelInput> = {}): ViewModel =>
  buildLiveViewModel({ overview, connection, now: NOW, state: liveInitialState(), analyses: new Map(), ...patch });
const textOf = (v: GateView) => [v.title, ...v.lines.map(l => l.text)].join("\n");
const STALE_RUN = /수집 시각·비용은 아직 연결 전|비용은 아직 연결 전/;

test("deadlines: the production gateway composes the date-candidate read, so LIVE_CAPABILITIES says so", () => {
  // POST /api/student/course-notices {action:"dates"} (workers/gateway/src/course-notices.ts) behind live/course-dates.ts.
  assert.equal(LIVE_CAPABILITIES.deadlines, true);
  const verified = view({ collection: { status: "committed", reason: null } });
  const reading = live(READY, verified, { courseDates: { state: "loading" } });
  assert.equal(reading.availability.deadlines.state, "loading");
  const none = live(READY, verified, { courseDates: { state: "ready", rows: [], unreadCourses: 0 } });
  assert.equal(none.availability.deadlines.state, "empty");
  assert.equal((none.availability.deadlines.state as string) !== "unavailable", LIVE_CAPABILITIES.deadlines, "the flag agrees with a served read");
});

test("gate: the first-read line names the deadline candidates as unconfirmed, and nothing is left 준비 중", () => {
  for (const v of [gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES), previewGateView(LIVE_CAPABILITIES)]) {
    const text = textOf(v);
    if (!/첫 읽기로 보이는 것/.test(text)) continue;
    assert.match(text, /^첫 읽기로 보이는 것 · 내 시간표\(과목·요일·교시\) · 공지 본문 · 마감 날짜 후보\(확인 전\)$/m);
    assert.doesNotMatch(text, /준비 중 · 마감 읽기/);
    for (const line of text.split("\n").filter(l => l.includes("마감"))) assert.match(line, /마감 날짜 후보/, "never a bare confirmed 마감");
  }
  assert.match(textOf(gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES)), /마감 날짜 후보\(확인 전\)/);
});

test("arrival: 00 names the date candidates as readable and keeps lecture video 준비 중", () => {
  assert.equal(arriveToday(LIVE_CAPABILITIES), "지금 읽을 수 있는 것은 내 시간표·공지 본문·마감 날짜 후보예요 · 강의 영상은 준비 중이에요");
});

test("run: round timing is read from the stored round; only a per-round cost total is missing", () => {
  const timed = live(READY, withRound(round({ startedAt: "2026-11-30T03:00:00Z", finishedAt: "2026-11-30T03:01:35Z" })));
  assert.doesNotMatch(timed.availability.run.reason, STALE_RUN);
  assert.match(timed.availability.run.reason, /수집 한 번의 비용 합계는 아직 없어요/);
  assert.match(timed.run.window, /12:00.*12:01/);
  const untimed = live(READY, withRound(round()));
  assert.doesNotMatch(untimed.availability.run.reason, STALE_RUN);
  assert.match(untimed.availability.run.reason, /이 수집 기록에는 시각이 없어요/);
  const none = live(READY, view({ collection: { status: "committed", reason: null } }));
  assert.doesNotMatch(none.availability.run.reason, STALE_RUN);
  assert.match(none.availability.run.reason, /저장된 수집 기록이 없어 수집 시각과 과목별 결과는 모름/);
  for (const [o, c] of [[null, withRound(round())], [{ status: "awaiting_collection" } as StudentOverview, withRound(round())],
    [{ status: "ready", courses: [], updatedAt: null } as StudentOverview, withRound(round())]] as const) {
    assert.doesNotMatch(live(o, c).availability.run.reason, STALE_RUN);
  }
});

test("needs: notices and date candidates are served elsewhere; the queue says it does not gather them, not 연결 전", () => {
  const vm = live(READY, view({ collection: { status: "committed", reason: null } }));
  for (const reason of [vm.availability.needs.reason, live(READY, view({ collection: { status: "committed", reason: null } })).availability.needs.reason]) {
    assert.doesNotMatch(reason, /연결 전/);
    assert.match(reason, /공지·과제와 마감 날짜 후보는 이 목록에 모으지 않아요/);
  }
});

test("inbox: without a reader the area says the notices were not read, not that the server is 연결 전", () => {
  const vm = live(READY, view({ collection: { status: "committed", reason: null } }));
  assert.equal(vm.availability.inbox.state, "unavailable");
  assert.doesNotMatch(vm.availability.inbox.reason, /서버 기능이 아직 연결 전/);
  assert.match(vm.availability.inbox.reason, /새 항목은 0이 아니라 모름/);
});

test("pinned (still true): new free-form notes have no server store, so the notes area keeps saying 연결 전", () => {
  // Fails once a note-creation route lands: then show it, or reword (DP04.42 inventory row 'notes').
  const vm = live(READY, view({ collection: { status: "committed", reason: null } }));
  assert.equal(vm.availability.notes.state, "unavailable");
  assert.match(vm.availability.notes.reason, /새 노트 만들기는 아직 연결 전이에요/);
});
