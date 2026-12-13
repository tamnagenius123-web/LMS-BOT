// DP03.3 U5: the stage's gate (04) and the landing (05), DOM-free parts (docs/design/ui/v3/ONBOARDING.md §9, §10 착지).
// - stageGateButtons / gateDockWords: in the stage the gate's body keeps [첫 읽기 시작] and [다시 연결하기]; the dock holds
//   exactly one button (나중에 연결 before a connection, 오늘로 가기 / 예시 워크스페이스로 계속 once the way on is the
//   landing), and never a second 나중에 연결.
// - landingKind / landingWords: A (verified), B (this page's submit could not be verified, or a stored unverified
//   connection), C (preview), and 나중에; B never says '저장했어요', A's receipt line comes from the gate's own steps.
// - tourStops: needs → strip → inbox, only the regions the option shows, at most three.
// - slotShows: the live today's example slot is filled after 나중에 / 건너뛰기 while signed-out, and never once a
//   connection exists.
// The DOM itself is walked in a browser by apps/web/scripts/check-onboarding.mjs (`check.mjs --modes onboarding`, §13):
// groups main (04 → 나중에 연결 / 예시 워크스페이스로 계속 and the landing), exits (00 건너뛰기·Esc and 바로 연결),
// gate (O8 a·b·c: 착지 A and B), gate2–gate4 and r5 (the stage's gate cell and the sheet), keys (the landings under
// keys) and r7 (R7B the landing dock under an option's palette or panel).
import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_CAPABILITIES, livePhase } from "../apps/web/src/core/live-model.js";
import { freshRecord, gateView, previewGateView, type GateView } from "../apps/web/src/core/onboarding/flow.js";
import { gateDockWords, gateStrings, stageGateButtons } from "../apps/web/src/core/onboarding/gate.js";
import { LANDING, landingKind, landingStrings, landingWords, slotShows, TOUR, tourStops } from "../apps/web/src/core/onboarding/landing.js";
import type {
  ConnectionSubmission, LiveConnection, LivePhase, OnboardingRecord, RegionName, StudentConnectionView, StudentOverview,
} from "../apps/web/src/core/types.js";
import { fixtureMarkers, markerHits } from "../apps/web/scripts/fixture-markers.mjs";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";

const BLOCKED = "live LMS login verification is not bound yet (test)";
const COURSES = [
  { id: "test-2026-2:TST1001:01", name: "테스트 과목 A", schedule: "월 1-2", room: null },
  { id: "test-2026-2:TST1002:01", name: "테스트 과목 B", schedule: "화 5-6", room: null },
  { id: "test-2026-2:TST1003:01", name: "테스트 과목 C", schedule: null, room: null },
];
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: null, ...patch,
});
const UNCONNECTED = view({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null } });
/** A first read that went through (#843): committed with its stored round. */
const COLLECTED = view({ collection: { status: "committed", reason: null, result: {
  roundId: "test-round", sequence: 1, snapshotRef: { tenantId: "app:test", artifactId: "test/round", revisionId: "1" }, status: "collected",
  courses: [{ courseKey: "test-2026-2:TST1001:01", status: "collected" }, { courseKey: "test-2026-2:TST1002:01", status: "collected" }, { courseKey: "test-2026-2:TST1003:01", status: "collected" }] } as StudentCollectionResult } });
const OVERVIEWS: (StudentOverview | null)[] = [null, { status: "ready", courses: COURSES, updatedAt: null }, { status: "awaiting_collection" },
  { status: "unavailable" }, { status: "sign_in_required" }, { status: "reauth_required" }];
const CONNECTIONS: LiveConnection[] = [null, "unavailable", UNCONNECTED,
  view({ state: "failed", verification: { status: "rejected", reason: BLOCKED } }),
  view({ state: "needs_user_action", verification: { status: "needs_user_action", reason: null } }),
  view({ verification: { status: "unavailable", reason: BLOCKED } }),
  view(), view({ collection: { status: "committed", reason: null } }), view({ collection: { status: "blocked", reason: "학교 쪽 응답이 없어요" } })];
const answered = (state: StudentConnectionView["state"], status: StudentConnectionView["verification"]["status"]): ConnectionSubmission =>
  ({ pending: false, answer: { state, verification: { status, reason: BLOCKED } } });
const SUBMISSIONS: (ConnectionSubmission | null)[] = [null, { pending: true, answer: null }, answered("connected", "unavailable"),
  answered("failed", "rejected"), answered("needs_user_action", "needs_user_action"), { pending: false, answer: { state: "connected", verification: { status: "verified", reason: null } } }];

function* views(): Generator<{ phase: LivePhase; v: GateView }> {
  for (const connection of CONNECTIONS) for (const overview of OVERVIEWS) {
    const phase = livePhase({ overview, connection });
    for (const submission of SUBMISSIONS) for (const requested of [false, true])
      yield { phase, v: gateView(phase, connection, overview, LIVE_CAPABILITIES, { submission, requested }) };
  }
}

// ---------- the gate in the stage: which button goes where ----------
test("stage gate: the dock holds exactly one button and never a second 나중에 연결; first-read and 다시 연결하기 stay in the gate body", () => {
  let n = 0;
  for (const { phase, v } of views()) {
    n++;
    const b = stageGateButtons(v), at = `${phase} · ${v.title}`;
    assert.ok(b.dock, `${at}: the dock always has its one way on`);
    assert.notEqual(b.body?.action, "land" as unknown, `${at}: the landing is the dock's, never a second button in the body`);
    const later = [b.body?.label, b.dock?.label].filter(l => l === "나중에 연결").length;
    assert.ok(later <= 1, `${at}: at most one 나중에 연결`);
    if (v.primary?.action === "first-read") assert.deepEqual(b.body, { action: "first-read", label: "첫 읽기 시작" }, at);
    if (b.dock?.command === "later") assert.equal(b.dock.quiet, true, `${at}: 나중에 연결 is the quiet way out (the form is the main action)`);
  }
  assert.ok(n > 500, `walked ${n} views`);
});

test("stage gate: signed-out asks for the form with 나중에 연결 in the dock; verified + not_started offers [첫 읽기 시작] (the only collect) with 오늘로 가기", () => {
  const out = gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES);
  assert.deepEqual(stageGateButtons(out), { body: null, dock: { command: "later", label: "나중에 연결", quiet: true } });
  const fresh = gateView("verified", view(), { status: "awaiting_collection" }, LIVE_CAPABILITIES);
  assert.deepEqual(stageGateButtons(fresh), { body: { action: "first-read", label: "첫 읽기 시작" }, dock: { command: "land", label: "오늘로 가기", quiet: true } });
  assert.ok(fresh.lines.some(l => l.text.includes("누르면 첫 읽기를 요청해요")));
  // an unverified answer to this page's submit: the landing (B) is the one way on, so it is the dock's primary
  const blocked = gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES, { submission: answered("connected", "unavailable"), requested: false });
  assert.deepEqual(stageGateButtons(blocked), { body: null, dock: { command: "land", label: "오늘로 가기", quiet: false } });
  const refused = gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES, { submission: answered("failed", "rejected"), requested: false });
  assert.equal(refused.form, true, "a refused attempt reopens the form");
  assert.deepEqual(stageGateButtons(refused), { body: null, dock: { command: "later", label: "나중에 연결", quiet: true } });
  const ready = gateView("verified", COLLECTED, { status: "ready", courses: COURSES, updatedAt: null }, LIVE_CAPABILITIES);
  assert.equal(ready.canLand, "auto");
  assert.deepEqual(stageGateButtons(ready).dock, { command: "land", label: "오늘로 가기", quiet: false }, "landing A starts by itself; the button only hurries it");
  assert.deepEqual(stageGateButtons(previewGateView(LIVE_CAPABILITIES)), { body: null, dock: { command: "land", label: "예시 워크스페이스로 계속", quiet: false } });
});

test("stage gate dock: its words say 연결 and follow the gate's pose and status word; the preview never promises a connection here", () => {
  const out = gateView("signed-out", UNCONNECTED, { status: "sign_in_required" }, LIVE_CAPABILITIES);
  const w = gateDockWords(out, "live");
  assert.equal(w.title, "학교 계정 연결");
  assert.equal(w.desc, "예시는 여기까지예요. 연결하면 예시를 모두 치우고 내 수업만 보여 줘요.");
  assert.deepEqual([w.pose, w.word, w.primary, w.command, w.quiet], ["waiting-you", "나를 기다림", "나중에 연결", "later", true]);
  const p = gateDockWords(previewGateView(LIVE_CAPABILITIES), "preview");
  assert.equal(p.primary, "예시 워크스페이스로 계속");
  assert.ok(!/연결하면/.test(p.desc), "the preview cannot connect: it says where connecting happens");
  for (const { v } of views()) {
    const d = gateDockWords(v, "live");
    assert.equal(d.word, v.word); assert.equal(d.pose, v.pose);
  }
});

// ---------- the landing ----------
test("landing kind: verified → A, an unverified answer here or a stored unverified connection → B, the preview → C, otherwise 나중에", () => {
  const k = (phase: LivePhase | null, answer: ConnectionSubmission["answer"] = null, mode: "live" | "preview" = "live") => landingKind({ mode, phase, answer });
  assert.equal(k("verified"), "verified");
  assert.equal(k("unverified"), "unverified");
  assert.equal(k("signed-out", answered("connected", "unavailable").answer), "unverified", "what every real connect gets today");
  assert.equal(k("signed-out", answered("unconnected", "unavailable").answer), "unverified");
  assert.equal(k("signed-out", answered("failed", "rejected").answer), "later", "a refused attempt read nothing: 나중에");
  assert.equal(k("signed-out", answered("needs_user_action", "needs_user_action").answer), "later");
  for (const p of ["signed-out", "server-unavailable", "checking", "rejected", "needs-user", "reauth"] as const) assert.equal(k(p), "later", p);
  assert.equal(k(null, null, "preview"), "preview");
  assert.equal(k("verified", null, "preview"), "preview", "the preview has no real connection");
});

test("landing words: A 이제 내 '오늘'이에요 with a receipt from the gate's steps, B never claims anything was saved, C says it is all example", () => {
  const ready = gateView("verified", COLLECTED, { status: "ready", courses: COURSES, updatedAt: null }, LIVE_CAPABILITIES);
  const a = landingWords("verified", ready);
  assert.equal(a.title, "이제 내 '오늘'이에요");
  assert.equal(a.desc, "학교 로그인 확인 ✓ · 시간표에서 과목 찾기(3과목) ✓ · 공지 본문 읽기 · 읽기 요청함 · 결과 모름");
  assert.equal(a.kicker, LANDING.cleared);
  const b = landingWords("unverified", null);
  assert.equal(b.title, "아직 아무것도 읽지 않았어요");
  assert.ok(!/저장했/.test(b.title + b.desc), "B never says 저장했어요 (the gateway stores nothing for an unverified attempt)");
  assert.match(b.desc, /필요해요/);
  const c = landingWords("preview", null);
  assert.equal(c.title, "여기부터는 예시 워크스페이스예요");
  assert.equal(c.kicker, null, "the preview's workspace is all example: nothing was cleared");
  assert.equal(b.kicker, LANDING.cleared);
  const later = landingWords("later", null);
  assert.match(later.desc, /필요해요/);
  assert.equal(later.kicker, null, "after 나중에 the live today's example slot holds an example: nothing claims they are all gone");
  // A without a gate (a replay by a connected student that skipped): still a receipt, never a bare 0
  const noTable = gateView("verified", COLLECTED, null, LIVE_CAPABILITIES);
  assert.ok(!/\b0\s*과목/.test(landingWords("verified", noTable).desc));
});

test("tour: needs → strip → inbox, only the regions the option shows, never more than three", () => {
  assert.deepEqual(TOUR.map(t => t.region), ["needs", "strip", "inbox"]);
  const has = (...rs: RegionName[]) => (r: RegionName) => rs.includes(r);
  assert.deepEqual(tourStops(has("needs", "strip", "inbox", "hero")).map(t => t.region), ["needs", "strip", "inbox"]);
  assert.deepEqual(tourStops(has("inbox", "needs")).map(t => t.region), ["needs", "inbox"]);
  assert.deepEqual(tourStops(has()), []);
  assert.match(TOUR[1]!.text, /0이 아니라 '모름'/);
});

test("example slot: filled on the live today after 나중에 / 건너뛰기 while signed-out; never in the preview, never once a connection exists", () => {
  const done = (patch: Partial<OnboardingRecord> = {}): OnboardingRecord => ({ ...freshRecord(1), step: "done", completed: true, exit: "later", ...patch });
  const s = (phase: LivePhase | null, record: OnboardingRecord | null, o: { mode?: "live" | "preview"; spent?: boolean } = {}) =>
    slotShows({ mode: o.mode ?? "live", phase, record, spent: o.spent ?? false });
  assert.equal(s("signed-out", done()), true);
  assert.equal(s("signed-out", done({ skipped: true })), true, "건너뛰기 lands the same way");
  assert.equal(s("signed-out", done(), { mode: "preview" }), false);
  assert.equal(s("signed-out", done(), { spent: true }), false, "once a connection existed on this page, never refilled");
  for (const p of ["checking", "server-unavailable", "verified", "unverified", "rejected", "needs-user", "reauth"] as const) assert.equal(s(p, done()), false, p);
  assert.equal(s("signed-out", null), false, "?onboarding=0 or never started: nothing");
  assert.equal(s("signed-out", done({ exit: "connect" })), false, "a submit made here: the needs band carries on, no example");
  assert.equal(s("signed-out", done({ exit: "returning" })), false);
  assert.equal(s("signed-out", { ...done(), step: "arrive" }), false, "a replay in progress: the stage shows the example");
});

test("U5 copy: no fixture marker, no English word, never '대기', never '연결하면 바로 첫 읽기를 요청해요' or '저장했어요'", async () => {
  const all = [...gateStrings(), ...landingStrings()];
  const markers = await fixtureMarkers();
  assert.deepEqual(markerHits(all.join("\n"), markers), []);
  assert.deepEqual(markerHits([...all, "데이터 분석 입문"].join("\n"), markers), ["데이터 분석 입문"], "negative control");
  assert.ok(!/[A-Za-z]{4,}/.test(all.join(" ")), all.filter(x => /[A-Za-z]{4,}/.test(x)).join(" | "));
  assert.ok(!all.some(x => x.includes("대기")));
  assert.ok(!all.some(x => x.includes("연결하면 바로 첫 읽기를 요청해요") || x.includes("저장했어요")));
  assert.ok(!/\d+\s*초/.test(all.join("\n")), "no unmeasured time");
});
