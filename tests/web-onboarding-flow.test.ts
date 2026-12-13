// DP03.3 first-run onboarding: the DOM-free flow (docs/design/ui/v3/ONBOARDING.md). shouldOnboard decides whether the
// stage opens on this load, the reducer moves the browser record through the steps idempotently, the guard keeps the
// record to its own fields, gateView says what the connection gate shows for every live phase, and the example corpus
// shares no string with the synthetic story's fixture markers (the live leak rule's list).
import assert from "node:assert/strict";
import test from "node:test";
import { createActions, initialState, liveInitialState, type Effects } from "../apps/web/src/core/actions.js";
import { demoFixtures } from "../apps/web/src/core/fixtures.js";
import { LIVE_CAPABILITIES, livePhase } from "../apps/web/src/core/live-model.js";
import { EXAMPLE, exampleStrings } from "../apps/web/src/core/onboarding/example.js";
import {
  dockProgress, freshRecord, gateView, isOnboardingRecord, LIVE_WAIT_MS, previewGateView, reduceOnboarding, shouldOnboard,
  type GateContext, type GateView, type OnboardingEvent,
} from "../apps/web/src/core/onboarding/flow.js";
import type {
  AppState, ConnectionSubmission, LiveCapabilities, LiveConnection, LivePhase, MascotPose, OnboardingRecord, OnboardingStep, Scope,
  StudentConnectionView, StudentOverview,
} from "../apps/web/src/core/types.js";
import { fixtureMarkers, markerHits } from "../apps/web/scripts/fixture-markers.mjs";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";

const NOW = 1_764_000_000_000;
const STEPS: OnboardingStep[] = ["arrive", "body", "video", "board", "gate", "done"];
const PHASES: LivePhase[] = ["checking", "signed-out", "rejected", "needs-user", "reauth", "unverified", "server-unavailable", "verified"];
const rec = (patch: Partial<OnboardingRecord> = {}): OnboardingRecord => ({ ...freshRecord(NOW), ...patch });

// ---------- 1. shouldOnboard (SPEC §3.3 table + URL parameters) ----------
test("shouldOnboard: preview shows on a first visit, resumes an unfinished record at its step, and never reopens a completed one", () => {
  const preview = (record: OnboardingRecord | null, search = "") => shouldOnboard({ mode: "preview", record, search, phase: null, waited: 0 });
  assert.deepEqual(preview(null), { kind: "show", step: "arrive", resume: false });
  for (const step of ["arrive", "body", "video", "board", "gate"] as const)
    assert.deepEqual(preview(rec({ step })), { kind: "show", step, resume: true }, `resume at ${step} (its end state, drawn statically)`);
  assert.deepEqual(preview(rec({ step: "done", completed: true })), { kind: "none" });
  assert.deepEqual(preview(rec({ step: "video", completed: true })), { kind: "none" }, "a replay interrupted by a reload does not reopen");
});

test("shouldOnboard: live waits for the first answer up to 2.5 s, then opens 00 (true for everyone)", () => {
  const live = (phase: LivePhase | null, waited: number, record: OnboardingRecord | null = null) =>
    shouldOnboard({ mode: "live", record, search: "", phase, waited });
  assert.equal(LIVE_WAIT_MS, 2500);
  assert.deepEqual(live("checking", 0), { kind: "wait", ms: 2500 });
  assert.deepEqual(live("checking", 1000), { kind: "wait", ms: 1500 });
  assert.deepEqual(live(null, 400), { kind: "wait", ms: 2100 }, "no snapshot yet reads as checking");
  assert.deepEqual(live("checking", 2500), { kind: "show", step: "arrive", resume: false });
  assert.deepEqual(live("checking", 9000, rec({ step: "board" })), { kind: "show", step: "board", resume: true });
  assert.deepEqual(live("checking", 9000, rec({ step: "done", completed: true })), { kind: "none" });
});

test("shouldOnboard: live opens for signed-out and an unreadable state, writes 'returning' for a connected student, lands a submit made here", () => {
  const live = (phase: LivePhase, record: OnboardingRecord | null = null) => shouldOnboard({ mode: "live", record, search: "", phase, waited: 0 });
  assert.deepEqual(live("signed-out"), { kind: "show", step: "arrive", resume: false });
  assert.deepEqual(live("server-unavailable"), { kind: "show", step: "arrive", resume: false }, "the gate then says the state could not be read");
  assert.deepEqual(live("signed-out", rec({ step: "gate", exit: "connect" })), { kind: "show", step: "gate", resume: true },
    "a submit that left no session (unverified today) comes back to the gate");
  for (const phase of ["rejected", "needs-user", "reauth", "unverified", "verified"] as const) {
    assert.deepEqual(live(phase), { kind: "returning" }, `${phase}: already connected in another browser`);
    assert.deepEqual(live(phase, rec({ step: "body" })), { kind: "returning" }, `${phase}: unfinished example, but connected`);
    assert.deepEqual(live(phase, rec({ step: "gate", exit: "connect" })), { kind: "land" }, `${phase}: submitted here, land statically`);
    assert.deepEqual(live(phase, rec({ step: "gate", exit: null })), { kind: "returning" });
    assert.deepEqual(live(phase, rec({ step: "done", completed: true, exit: "later" })), { kind: "none" });
  }
});

test("shouldOnboard: ?onboarding=0 never shows, ?onboarding=1 replays from 00 regardless of the record, ?state= (review) never shows", () => {
  const ask = (mode: "preview" | "live", search: string, record: OnboardingRecord | null, phase: LivePhase | null = null) =>
    shouldOnboard({ mode, record, search, phase, waited: 0 });
  for (const mode of ["preview", "live"] as const) {
    assert.deepEqual(ask(mode, "?onboarding=0", null, "signed-out"), { kind: "none" }, mode);
    assert.deepEqual(ask(mode, "?onboarding=0&onboarding=1", null, "signed-out"), { kind: "none" }, "0 wins");
    assert.deepEqual(ask(mode, "?onboarding=1", rec({ step: "done", completed: true }), "verified"), { kind: "show", step: "arrive", resume: false }, mode);
    assert.deepEqual(ask(mode, "?onboarding=1", null, "checking"), { kind: "show", step: "arrive", resume: false }, "00 is true for everyone: no wait");
    assert.deepEqual(ask(mode, "?ui=c&state=empty", null, "signed-out"), { kind: "none" }, mode);
    assert.deepEqual(ask(mode, "?state=auth&onboarding=1", null, "signed-out"), { kind: "show", step: "arrive", resume: false }, "an explicit 1 wins, like drop=1");
  }
  assert.deepEqual(ask("preview", "?ui=a&drop=0", null), { kind: "show", step: "arrive", resume: false }, "other parameters do not matter");
});

// ---------- 2. reducer (SPEC §4 transitions) ----------
const apply = (r: OnboardingRecord | null, ...events: OnboardingEvent[]) => events.reduce<OnboardingRecord | null>((x, e) => reduceOnboarding(x, e, NOW), r);

test("reducer: the main path 00 → 01 → 02 → 03 → 04 → landing, with the example's throwaway choices", () => {
  const opened = reduceOnboarding(null, { type: "open" }, NOW);
  assert.deepEqual(opened, freshRecord(NOW));
  assert.deepEqual(opened, { v: 1, step: "arrive", completed: false, skipped: false, exit: null, example: { pick: null, boarded: false }, tour: "pending", updatedAt: NOW });
  const at = (step: OnboardingStep) => ({ type: "advance", to: step }) as OnboardingEvent;
  const r = apply(opened, at("body"), at("video"), { type: "pick", pick: "this-week" }, at("board"), { type: "board", boarded: true }, at("gate"), { type: "submitted" }, { type: "land" });
  assert.deepEqual(r, { v: 1, step: "done", completed: true, skipped: false, exit: "connect", example: { pick: "this-week", boarded: true }, tour: "pending", updatedAt: NOW });
  assert.deepEqual(apply(opened, at("body"), at("video"), at("board"), at("gate"), { type: "land" })?.exit, "later", "a landing without a submit here (preview C, [오늘로 가기])");
  const repicked = apply(opened, at("body"), at("video"), { type: "pick", pick: "this-week" }, { type: "pick", pick: "next-week" }, { type: "pick", pick: null });
  assert.equal(repicked?.example.pick, null, "다시 고르기, then 고르지 않고 다음");
  assert.equal(apply(opened, at("body"), at("video"), at("board"), { type: "board", boarded: true }, { type: "board", boarded: false })?.example.boarded, false, "토스트 [되돌리기]");
});

test("reducer: 바로 연결, 건너뛰기/Esc, 나중에 연결, and 재개", () => {
  const opened = freshRecord(NOW);
  assert.deepEqual(apply(opened, { type: "connect-now" }), { ...opened, step: "gate", skipped: true });
  for (const step of ["arrive", "body", "video", "board"] as const)
    assert.deepEqual(apply(rec({ step }), { type: "skip" }), { ...rec({ step }), step: "done", completed: true, skipped: true, exit: "later" }, `skip at ${step}`);
  assert.deepEqual(apply(rec({ step: "gate" }), { type: "later" }), { ...rec({ step: "gate" }), step: "done", completed: true, exit: "later" });
  assert.deepEqual(apply(rec({ step: "gate" }), { type: "skip" }), apply(rec({ step: "gate" }), { type: "later" }), "Esc at the gate is 나중에 연결");
  assert.equal(apply(rec({ step: "gate" }), { type: "submitted" }, { type: "later" })?.exit, "connect", "the submit stays a fact");
  const resumed = rec({ step: "video", example: { pick: "next-week", boarded: false } });
  assert.equal(reduceOnboarding(resumed, { type: "open" }, NOW + 5), resumed, "a resume opens the stored step; nothing is written");
});

test("reducer: transitions out of order are no-ops that return the same record", () => {
  const cases: [OnboardingStep, OnboardingEvent][] = [
    ["arrive", { type: "advance", to: "video" }], ["body", { type: "advance", to: "body" }], ["gate", { type: "advance", to: "board" }],
    ["body", { type: "pick", pick: "this-week" }], ["video", { type: "board", boarded: true }], ["board", { type: "submitted" }],
    ["video", { type: "land" }], ["body", { type: "later" }], ["body", { type: "connect-now" }], ["done", { type: "skip" }],
    ["done", { type: "advance", to: "body" }],
  ];
  for (const [step, event] of cases) {
    const r = rec({ step, completed: step === "done" });
    assert.equal(reduceOnboarding(r, event, NOW + 1), r, `${event.type} at ${step}`);
  }
});

test("reducer: returning, replay and tour", () => {
  const returning = reduceOnboarding(null, { type: "returning" }, NOW);
  assert.deepEqual(returning, { ...freshRecord(NOW), step: "done", completed: true, exit: "returning", tour: "done" });
  assert.deepEqual(apply(rec({ step: "body" }), { type: "returning" }), { ...rec({ step: "body" }), step: "done", completed: true, exit: "returning", tour: "done" });
  const done = rec({ step: "done", completed: true, exit: "later", skipped: true, example: { pick: "this-week", boarded: true }, tour: "done" });
  assert.equal(reduceOnboarding(done, { type: "returning" }, NOW + 1), done, "a completed record keeps its own exit");
  assert.deepEqual(apply(done, { type: "replay" }), { ...done, step: "arrive", skipped: false, example: { pick: null, boarded: false }, tour: "pending" },
    "a replay plays from 00 and keeps completed (a reload mid-replay does not reopen)");
  assert.deepEqual(reduceOnboarding(null, { type: "replay" }, NOW), freshRecord(NOW));
  assert.deepEqual(apply(done, { type: "tour", state: "pending" })?.tour, "pending");
  const unfinished = rec({ step: "board", tour: "done" });
  assert.equal(reduceOnboarding(unfinished, { type: "tour", state: "pending" }, NOW + 1), unfinished, "the tour belongs to the landing");
  assert.equal(reduceOnboarding(null, { type: "tour", state: "pending" }, NOW), null);
});

test("reducer: every event is idempotent from every step, writes updatedAt only on a change, and keeps the record guardable", () => {
  const events: OnboardingEvent[] = [
    { type: "open" }, { type: "advance", to: "body" }, { type: "advance", to: "video" }, { type: "advance", to: "board" }, { type: "advance", to: "gate" },
    { type: "connect-now" }, { type: "pick", pick: "this-week" }, { type: "pick", pick: "next-week" }, { type: "pick", pick: null },
    { type: "board", boarded: true }, { type: "board", boarded: false }, { type: "submitted" }, { type: "skip" }, { type: "later" }, { type: "land" },
    { type: "returning" }, { type: "tour", state: "pending" }, { type: "tour", state: "done" }, { type: "replay" },
  ];
  const starts: (OnboardingRecord | null)[] = [null, ...STEPS.map(step => rec({ step, completed: step === "done", updatedAt: NOW - 10 })),
    rec({ step: "arrive", completed: true, exit: "returning", updatedAt: NOW - 10 })];
  for (const start of starts) for (const event of events) {
    const once = reduceOnboarding(start, event, NOW), twice = reduceOnboarding(once, event, NOW + 99);
    const label = `${start?.step ?? "null"} + ${JSON.stringify(event)}`;
    assert.equal(twice, once, label + ": the second application changes nothing (same object, no second write)");
    if (once === null) { assert.equal(start, null, label); continue; }
    assert.ok(isOnboardingRecord(once), label + ": guardable");
    assert.equal(once.updatedAt, once === start ? start.updatedAt : NOW, label);
    if (once.step === "done") assert.equal(once.completed, true, label + ": done is completed");
  }
});

test("dock progress: one bar of four (본문 · 영상 · 고르기 · 연결) and the step chip", () => {
  assert.deepEqual(dockProgress(rec({ step: "body" })), { chip: "1/3 · 제목 말고 본문", cells: ["on", "todo", "todo", "todo"] });
  assert.deepEqual(dockProgress(rec({ step: "video" })), { chip: "2/3 · 영상에서만 나온 말", cells: ["done", "on", "todo", "todo"] });
  assert.deepEqual(dockProgress(rec({ step: "board" })), { chip: "3/3 · 너는 고르기만", cells: ["done", "done", "on", "todo"] });
  assert.deepEqual(dockProgress(rec({ step: "gate" })), { chip: "연결", cells: ["done", "done", "done", "on"] });
  assert.deepEqual(dockProgress(rec({ step: "gate", skipped: true })), { chip: "연결", cells: ["todo", "todo", "todo", "on"] }, "바로 연결: the beats were not seen");
  assert.deepEqual(dockProgress(rec({ step: "arrive" })).chip, null);
  assert.deepEqual(dockProgress(rec({ step: "done", completed: true })), { chip: null, cells: ["done", "done", "done", "done"] });
});

// ---------- 3. gateView (every phase × collection × overview, submissions and the first-read button) ----------
const REASON = "upstream said: verification gateway closed (raw)";
/** A collection reason in the server's own Korean words (shown, verbatim, as an auxiliary line); a bare code is never shown
 *  (live-model collectReason, student-connect). */
const COL_REASON = "학교 서버가 이번 수집 요청을 받지 않았어요 (원문)";
const COL_CODE = "source_unavailable";
const COURSES = [
  { id: "test-2026-2:TST1001:01", name: "테스트 과목 A", schedule: "월 1-2", room: null },
  { id: "test-2026-2:TST1002:01", name: "테스트 과목 B", schedule: "화 5-6", room: null },
  { id: "test-2026-2:TST1003:01", name: "테스트 과목 C", schedule: null, room: null },
];
const round = (status: StudentCollectionResult["status"], courses: StudentCollectionResult["courses"]): StudentCollectionResult => ({
  roundId: "test-round", sequence: 1, snapshotRef: { tenantId: "app:test", artifactId: "test/round", revisionId: "1" }, status, courses,
} as StudentCollectionResult);
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: null, ...patch,
});
const OVERVIEWS: (StudentOverview | null)[] = [null, { status: "ready", courses: COURSES, updatedAt: null }, { status: "ready", courses: [], updatedAt: null },
  { status: "awaiting_collection" }, { status: "unavailable" }, { status: "forbidden" }, { status: "reauth_required" }, { status: "sign_in_required" }];
const COLLECTIONS: StudentConnectionView["collection"][] = [
  { status: "not_started", reason: null }, { status: "blocked", reason: COL_REASON }, { status: "blocked", reason: COL_CODE }, { status: "committed", reason: null },
  { status: "committed", reason: null, result: round("collected", COURSES.map(c => ({ courseKey: c.id, status: "collected" as const }))) },
  { status: "blocked", reason: COL_REASON, result: round("collected", COURSES.map(c => ({ courseKey: c.id, status: "collected" as const }))) },
  { status: "blocked", reason: null, result: round("awaiting-auth", [{ courseKey: COURSES[0]!.id, status: "awaiting-auth", fault: "reauth_required" }]) },
  { status: "blocked", reason: null, result: round("partial", [{ courseKey: COURSES[0]!.id, status: "collected" }, { courseKey: COURSES[1]!.id, status: "failed", fault: "source_unavailable" }]) },
];
const CONNECTIONS: LiveConnection[] = [
  null, "unavailable",
  view({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null } }),
  view({ state: "failed", verification: { status: "rejected", reason: REASON } }), view({ state: "failed", verification: { status: "rejected", reason: null } }),
  view({ state: "needs_user_action", verification: { status: "needs_user_action", reason: REASON } }),
  view({ verification: { status: "unavailable", reason: REASON } }),
  ...COLLECTIONS.map(collection => view({ collection })),
];
const answer = (state: StudentConnectionView["state"], status: StudentConnectionView["verification"]["status"]): ConnectionSubmission =>
  ({ pending: false, answer: { state, verification: { status, reason: REASON } } });
const SUBMISSIONS: (ConnectionSubmission | null)[] = [null, { pending: true, answer: null }, { pending: false, answer: null },
  answer("unconnected", "unavailable"), answer("connected", "unavailable"), answer("failed", "rejected"), answer("needs_user_action", "needs_user_action"),
  { pending: false, answer: { state: "connected", verification: { status: "verified", reason: null } } }];
const CAPS: LiveCapabilities[] = [LIVE_CAPABILITIES, { timetable: true, notices: true, deadlines: true }];

interface Case { phase: LivePhase; connection: LiveConnection; overview: StudentOverview | null; caps: LiveCapabilities; at: GateContext; v: GateView }
function* gateCases(): Generator<Case> {
  for (const connection of CONNECTIONS) for (const overview of OVERVIEWS) {
    const phase = livePhase({ overview, connection });
    for (const caps of CAPS) for (const submission of SUBMISSIONS) for (const requested of [false, true]) {
      const at = { submission, requested };
      yield { phase, connection, overview, caps, at, v: gateView(phase, connection, overview, caps, at) };
    }
  }
}
const textOf = (v: GateView) => [v.chip, v.title, v.word, v.primary?.label ?? "", v.exit?.label ?? "", ...v.lines.map(l => l.text), ...v.steps.flatMap(s => [s.label, s.note])].join("\n");
const POSES: MascotPose[] = ["idle-wave", "reading", "waiting-you", "done", "oops", "sleepy"];
const WORDS = ["작업 중", "나를 기다림", "완료", "확인 중", "오류", "로그인 확인 불가", "서버 응답 없음"];

test("gateView: every phase × collection × overview has a title and exactly one way forward", () => {
  const seen = new Set<LivePhase>();
  let n = 0;
  for (const { phase, v, at } of gateCases()) {
    n++; seen.add(phase);
    const label = `${phase} ${JSON.stringify(at)} → ${v.title}`;
    assert.ok(v.title.length > 0 && v.chip.length > 0, label);
    assert.ok(POSES.includes(v.pose), label + ": pose");
    assert.ok(WORDS.includes(v.word), label + ": the status chip uses the existing words (never 대기)");
    assert.equal(v.steps.length, 3, label);
    assert.deepEqual(v.steps.map(s => s.label), ["학교 로그인 확인", "시간표에서 과목 찾기", "공지 본문 읽기"], label);
    switch (v.next) {
      case "primary": assert.ok(v.primary, label); break;
      case "form": assert.equal(v.form, true, label); break;
      case "land": assert.equal(v.canLand, "auto", label); break;
      case "section": case "wait": break;
      default: assert.fail(label + ": unknown next");
    }
    assert.equal(v.canLand === "auto", v.next === "land", label + ": only the landing A starts by itself");
    const lands = [v.primary, v.exit].filter(b => b?.action === "land");
    assert.equal(v.canLand === "button", lands.length === 1, label + ": a button landing has exactly one land button");
    if (v.canLand === false) assert.equal(lands.length, 0, label);
    if (v.primary && v.exit) assert.notEqual(v.primary.action, v.exit.action, label + ": one control per action");
    assert.ok(v.lines.every(l => l.text.trim().length > 0), label);
  }
  assert.deepEqual([...seen].sort(), [...PHASES].sort(), "the matrix reaches every phase through livePhase");
  assert.ok(n > 1000, `matrix size ${n}`);
});

test("gateView: the server's own reasons appear only as auxiliary lines, verbatim", () => {
  for (const { phase, v, at } of gateCases()) {
    const label = `${phase} ${JSON.stringify(at)} → ${v.title}`;
    for (const raw of [REASON, COL_REASON]) {
      const rest = JSON.stringify({ ...v, lines: v.lines.filter(l => !l.aux) });
      assert.ok(!rest.includes(raw), label + ": a reason outside the auxiliary lines");
      for (const line of v.lines.filter(l => l.text.includes(raw))) assert.equal(line.text, raw, label + ": verbatim, alone on its line");
    }
    for (const line of v.lines.filter(l => l.aux)) assert.ok(line.text === REASON || line.text === COL_REASON, label + ": aux lines carry only server words");
    assert.ok(!JSON.stringify(v).includes(COL_CODE), label + ": an internal code is never shown");
  }
});

test("gateView: first collection is the student's explicit click (no automatic request), and the copy says so before the click", () => {
  let offered = 0;
  for (const { phase, connection, v, at } of gateCases()) {
    const label = `${phase} ${JSON.stringify(at)} → ${v.title}`;
    const all = textOf(v);
    assert.doesNotMatch(all, /연결하면 바로 첫 읽기를 요청해요/, label);
    const col = typeof connection === "object" && connection !== null ? connection.collection : null;
    const offers = v.primary?.action === "first-read";
    if (offers) {
      offered++;
      assert.equal(phase, "verified", label);
      assert.equal(col?.status, "not_started", label);
      assert.equal(at.requested, false, label + ": never offered again while the request is in flight");
      assert.equal(v.primary?.label, "첫 읽기 시작", label);
      assert.equal(v.next, "primary", label);
      assert.ok(v.lines.some(l => !l.aux && l.text.includes("누르면 첫 읽기를 요청해요")), label + ": what the button will do, before the click");
      assert.notEqual(v.canLand, "auto", label + ": nothing moves on without the click");
    } else {
      assert.ok(!(phase === "verified" && col?.status === "not_started" && !at.requested), label + ": verified + not_started always offers the button");
    }
  }
  assert.ok(offered > 0);
  const before = gateView("signed-out", CONNECTIONS[2]!, { status: "sign_in_required" }, LIVE_CAPABILITIES, { submission: null, requested: false });
  assert.match(textOf(before), /첫 읽기 시작/, "the gate says reading starts only from the button");
  assert.doesNotMatch(textOf(before), /연결하면 바로/);
});

test("gateView: the table of SPEC §4.5 as the code reads today (a refused or unverified submit stores nothing and leaves no session)", () => {
  const caps = LIVE_CAPABILITIES, none: GateContext = { submission: null, requested: false };
  const unconnected = CONNECTIONS[2]!, signedOut: StudentOverview = { status: "sign_in_required" };
  const g = (phase: LivePhase, c: LiveConnection, o: StudentOverview | null, at: GateContext = none) => gateView(phase, c, o, caps, at);

  const first = g("signed-out", unconnected, signedOut);
  assert.deepEqual([first.chip, first.title, first.next, first.form, first.exit], ["학교 계정 연결 · 한 번만", "이제 내 수업으로 채워 볼까요?", "form", true, { action: "later", label: "나중에 연결" }]);
  assert.deepEqual([first.pose, first.word], ["waiting-you", "나를 기다림"]);
  assert.deepEqual(first.steps.map(s => s.state), ["todo", "todo", "todo"]);
  assert.equal(first.steps[2]!.note, "", "an available original reader is not a completed first read");
  assert.match(textOf(first), /과제 제출은 하지 않아요/);

  const pending = g("checking", null, null, { submission: { pending: true, answer: null }, requested: false });
  assert.deepEqual([pending.title, pending.next, pending.pose, pending.word, pending.exit?.label], ["학교 로그인을 확인하고 있어요", "wait", "reading", "확인 중", "나중에 연결"]);
  assert.deepEqual(pending.steps.map(s => s.state), ["run", "todo", "todo"], "no fake timer or percent: ① is just running");

  // Today every real submit gets verification 'unavailable' (check.mjs BLOCKED_REASON); the gateway stores nothing and the
  // snapshot returns to signed-out (through a transient server-unavailable): the submit's answer decides, not the phase.
  const unverifiedSubmit = { submission: answer("unconnected", "unavailable"), requested: false };
  for (const [phase, c, o] of [["signed-out", unconnected, signedOut], ["server-unavailable", "unavailable", null], ["checking", null, null]] as const) {
    const v = g(phase, c, o, unverifiedSubmit);
    assert.deepEqual([v.title, v.pose, v.word, v.canLand, v.primary], ["지금은 학교 로그인을 확인할 수 없어요", "oops", "로그인 확인 불가", "button", { action: "land", label: "오늘로 가기" }], phase);
    assert.doesNotMatch(textOf(v), /저장했어요|저장됐어요|저장돼 있/, phase + ": nothing was stored, so nothing says it was");
    assert.match(textOf(v), /저장되지 않았/);
    assert.equal(v.steps[0]!.state, "fail");
    assert.ok(v.lines.some(l => l.aux && l.text === REASON));
  }
  const refused = g("signed-out", unconnected, signedOut, { submission: answer("failed", "rejected"), requested: false });
  assert.deepEqual([refused.title, refused.form, refused.next, refused.exit?.label, refused.pose], ["학교 로그인이 거부됐어요", true, "form", "나중에 연결", "waiting-you"]);
  assert.doesNotMatch(textOf(refused), /저장했어요|저장됐어요/);
  const needsUser = g("signed-out", unconnected, signedOut, { submission: answer("needs_user_action", "needs_user_action"), requested: false });
  assert.deepEqual([needsUser.title, needsUser.primary], ["학교 로그인을 직접 마쳐 주세요", { action: "open-form", label: "다시 연결하기" }]);

  // Stored states (a legacy sealed credential) are the phase's own.
  const stored = g("unverified", CONNECTIONS[6]!, { status: "forbidden" });
  assert.deepEqual([stored.title, stored.canLand, stored.primary?.label, stored.word], ["학교 로그인을 아직 확인하지 못했어요", "button", "오늘로 가기", "로그인 확인 불가"]);
  assert.match(textOf(stored), /저장돼 있/, "true here: the credential is stored");
  const down = g("server-unavailable", "unavailable", null);
  assert.deepEqual([down.title, down.canLand, down.next, down.word], ["연결 상태를 확인하지 못했어요", "button", "section", "서버 응답 없음"]);
  assert.equal([down.primary, down.exit].find(b => b?.action === "land")?.label, "오늘로 가기");
  assert.deepEqual([g("rejected", CONNECTIONS[3]!, null).form, g("reauth", view(), { status: "reauth_required" }).form], [true, true]);
  // r3 D5: the section beside the gate shows the school's reason (or its own fallback); the gate says what it means.
  assert.match(g("rejected", CONNECTIONS[4]!, null).lines.map(l => l.text).join(), /학교가 이 아이디와 비밀번호로는 로그인을 받지 않았어요/);

  // Verified.
  const notStarted = g("verified", view(), { status: "awaiting_collection" });
  assert.deepEqual([notStarted.title, notStarted.primary, notStarted.exit, notStarted.canLand],
    ["학교 로그인을 확인했어요", { action: "first-read", label: "첫 읽기 시작" }, { action: "land", label: "오늘로 가기" }, "button"]);
  assert.deepEqual(notStarted.steps.map(s => s.state), ["done", "todo", "todo"]);
  const asked = g("verified", view(), { status: "awaiting_collection" }, { submission: null, requested: true });
  assert.deepEqual([asked.title, asked.next, asked.primary], ["첫 읽기를 요청하고 있어요", "wait", null]);
  const transient = g("checking", null, null, { submission: null, requested: true });
  assert.equal(transient.title, "첫 읽기를 요청하고 있어요", "the reload after collect() is not '연결 상태를 확인하지 못했어요'");
  // Since #843 a first read that went through answers committed with its stored round (a receipt): those are the views
  // below. committed with no round is a record from before results were kept (repair R17, its own test).
  const collected = { status: "committed", reason: null, result: round("collected", COURSES.map(c => ({ courseKey: c.id, status: "collected" as const }))) } as const;
  const committedNoTimetable = g("verified", view({ collection: collected }), { status: "awaiting_collection" }, { submission: null, requested: true });
  assert.equal(committedNoTimetable.title, "읽기를 요청했어요");
  assert.equal(committedNoTimetable.steps[1]!.note, "요청함 · 결과 모름");
  const found = g("verified", view({ collection: collected }), { status: "ready", courses: COURSES, updatedAt: null });
  assert.deepEqual([found.title, found.next, found.canLand, found.pose, found.word], ["내 시간표를 찾았어요", "land", "auto", "done", "완료"]);
  assert.deepEqual(found.steps.map(s => [s.state, s.note]), [["done", "확인됨"], ["done", "3과목"], ["unknown", "읽기 요청함 · 결과 모름"]]);
  const noCourse = g("verified", view({ collection: collected }), { status: "ready", courses: [], updatedAt: null });
  assert.doesNotMatch(noCourse.steps[1]!.note, /\d/, "never a bare 0");
  const readsNotices = gateView("verified", view({ collection: collected }), { status: "ready", courses: COURSES, updatedAt: null },
    { timetable: true, notices: true, deadlines: false }, { submission: null, requested: true });
  assert.deepEqual([readsNotices.steps[2]!.state, readsNotices.steps[2]!.note], ["unknown", "읽기 요청함 · 결과 모름"], "the capability flag changes the copy");
  const blocked = g("verified", view({ collection: { status: "blocked", reason: COL_REASON } }), { status: "ready", courses: COURSES, updatedAt: null });
  assert.deepEqual([blocked.title, blocked.pose, blocked.word, blocked.canLand], ["읽기가 막혔어요", "oops", "오류", "button"]);
  assert.ok(blocked.lines.some(l => l.aux && l.text === COL_REASON));
  const relogin = g("verified", CONNECTIONS[13]!, { status: "ready", courses: COURSES, updatedAt: null });
  assert.deepEqual([relogin.title, relogin.form, relogin.next], ["학교 로그인을 다시 확인해 주세요", true, "form"]);
  for (const c of [view(), view({ collection: collected }), view({ collection: { status: "committed", reason: null } })])
    assert.equal(g("verified", c, OVERVIEWS[1]!).form, false, "a verified connection never reopens the form by itself");
});

test("gateView: the preview gate never says connected and continues into the example workspace", () => {
  const v = previewGateView(LIVE_CAPABILITIES);
  assert.deepEqual([v.primary, v.form, v.canLand, v.next], [{ action: "land", label: "예시 워크스페이스로 계속" }, false, "button", "primary"]);
  assert.doesNotMatch(textOf(v), /연결됨|연결했어요|확인했어요/);
  // the slot holds the preview's own notice ('…일반 주소에서 연결해요', context.ts previewNotice); the lines do not repeat it
  assert.doesNotMatch(textOf(v), /실제 학생 계정과 연결되지 않아요/);
  assert.match(textOf(v), /예시 워크스페이스/);
});

// ---------- 4. record guard ----------
test("record guard: exactly the record's own fields, enumerated values, no id or password-looking field", () => {
  assert.ok(isOnboardingRecord(freshRecord(NOW)));
  const ok = freshRecord(NOW) as unknown as Record<string, unknown>;
  const bad: [string, unknown][] = [
    ["null", null], ["array", [ok]], ["string", JSON.stringify(ok)], ["v2", { ...ok, v: 2 }], ["unknown step", { ...ok, step: "intro" }],
    ["done but not completed", { ...ok, step: "done", completed: false }], ["completed as text", { ...ok, completed: "true" }],
    ["skipped missing", (({ skipped: _, ...rest }) => rest)(ok)], ["bad exit", { ...ok, exit: "connected" }],
    ["bad pick", { ...ok, example: { pick: "tomorrow", boarded: false } }], ["extra example field", { ...ok, example: { pick: null, boarded: false, date: "x" } }],
    ["bad tour", { ...ok, tour: "maybe" }], ["updatedAt text", { ...ok, updatedAt: "now" }], ["updatedAt NaN", { ...ok, updatedAt: Number.NaN }],
    ["updatedAt negative", { ...ok, updatedAt: -1 }],
    ["loginId", { ...ok, loginId: "test-student" }], ["password", { ...ok, password: "x" }], ["pw", { ...ok, pw: "x" }],
    ["studentId", { ...ok, studentId: "test-student" }], ["login_id", { ...ok, login_id: "test-student" }], ["학번", { ...ok, 학번: "test-student" }],
    ["connection outcome", { ...ok, connection: "verified" }], ["phase", { ...ok, phase: "verified" }], ["extra", { ...ok, note: "" }],
  ];
  for (const [label, v] of bad) assert.equal(isOnboardingRecord(v), false, label);
  for (const step of STEPS) assert.equal(isOnboardingRecord({ ...ok, step, completed: true }), true, step);
});

// ---------- 5. the example corpus × fixture markers ----------
test("example corpus: shares no string with the synthetic story's fixture markers (check.mjs leak list)", async () => {
  const markers = await fixtureMarkers();
  assert.ok(markers.length >= 90, `markers ${markers.length}: the list is not empty or truncated`);
  assert.ok(markers.includes("데이터 분석 입문") && markers.includes("하린"), "the list is the story's");
  const corpus = exampleStrings();
  assert.ok(corpus.length >= 30, "the whole Appendix A corpus is listed");
  assert.deepEqual(markerHits(corpus.join("\n"), markers), []);
  // the gate's copy renders on the normal URL too
  const gate = new Set<string>();
  for (const { v } of gateCases()) for (const t of textOf(v).split("\n")) if (t !== REASON && t !== COL_REASON) gate.add(t);
  for (const t of textOf(previewGateView(LIVE_CAPABILITIES)).split("\n")) gate.add(t);
  assert.deepEqual(markerHits([...gate].join("\n"), markers), []);
  // negative control: the check detects a story string
  assert.deepEqual(markerHits([...corpus, "데이터 분석 입문 공지"].join("\n"), markers), ["데이터 분석 입문"]);
});

test("example corpus: periods only, judgments from the body with the source line, dates stay candidates", () => {
  const all = exampleStrings().join("\n");
  assert.doesNotMatch(all, /\d{1,2}\/\d{1,2}|\d{1,2}월 \d{1,2}일/, "no absolute date");
  for (const m of all.matchAll(/\d{1,2}:\d{2}/g)) assert.ok(["23:50", "24:16", "24:40"].includes(m[0]), `only video positions, never a clock time: ${m[0]}`);
  const n = EXAMPLE.notice;
  assert.doesNotMatch(n.title, /휴강/, "the title alone does not say it");
  assert.ok(n.body.join("\n").includes(n.span) && n.span.includes("휴강"), "the verdict rests on the body");
  assert.match(n.verdictTitle, /휴강/);
  assert.match(n.source, /원문/);
  const v = EXAMPLE.video;
  assert.ok(v.transcript.some(line => line.text.includes(v.span)), "the quiz comes from the transcript");
  assert.equal(v.candidates.length, 2, "two candidates; the date is the student's pick");
  assert.deepEqual(v.candidates.map(c => c.pick), ["next-week", "this-week"], "repair R3: the quoted words' own reading first");
  assert.match(v.deadline.candidate, /후보/);
  assert.deepEqual(EXAMPLE.courses, ["자료구조", "현대소설의 이해", "통계학 입문"]);
  assert.ok(EXAMPLE.classes.every(c => /^\d-\d교시$/.test(c.period)), "periods only");
});

// ---------- actions.onboarding ----------
function harness(live: boolean, onboarding: OnboardingRecord | null) {
  let state: AppState = { ...(live ? liveInitialState() : initialState(demoFixtures)), onboarding };
  const log: Scope[][] = [];
  const fx: Effects = {
    openAddMaterial() {}, openMaterial() {}, openSource() {}, announce() {}, confirm: () => true, later() {}, reducedMotion: () => false,
    setReviewUrl() {}, newId: () => "id1", persistRecord: () => true, removeRecord: () => true, navigate() {},
  };
  const actions = createActions({ get state() { return state; }, fixtures: live ? null : demoFixtures, commit: (next, scopes) => { state = next; log.push(scopes); },
    clock: () => "09:00", studyState: () => "none" }, fx);
  return { actions, get state() { return state; }, log };
}

test("actions.onboarding: replay and tour commit the record under the 'onboarding' scope, in both modes, idempotently", () => {
  assert.equal(initialState(demoFixtures).onboarding, null);
  assert.equal(liveInitialState().onboarding, null);
  for (const live of [false, true]) {
    const done = rec({ step: "done", completed: true, exit: "later", tour: "done" });
    const h = harness(live, done);
    h.actions.onboarding.replay();
    assert.deepEqual(h.log, [["onboarding"]]);
    assert.equal(h.state.onboarding?.step, "arrive");
    assert.equal(h.state.onboarding?.completed, true);
    h.actions.onboarding.replay();
    assert.deepEqual(h.log, [["onboarding"]], "nothing to write the second time");
    const t = harness(live, done);
    t.actions.onboarding.tour();
    assert.deepEqual([t.log, t.state.onboarding?.tour], [[["onboarding"]], "pending"]);
    const fresh = harness(live, null);
    fresh.actions.onboarding.tour();
    assert.deepEqual([fresh.log, fresh.state.onboarding], [[], null], "no tour before a landing");
  }
});
