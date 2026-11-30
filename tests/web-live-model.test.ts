// DP03.2: the normal URL's ViewModel comes only from the student's real sources (GET /api/student/overview through
// student-live's single read, GET /api/student/connection) plus the student's own local edits. Anything without a
// real source is an honest empty or unavailable state; no synthetic fixture value may render as real (LIVE-01B).
import assert from "node:assert/strict";
import test from "node:test";
import { initialState, liveInitialState } from "../apps/web/src/core/actions.js";
import { demoFixtures } from "../apps/web/src/core/fixtures.js";
import { AREAS, buildLiveViewModel, liveDefaultView, parseMeetings, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import { buildViewModel } from "../apps/web/src/core/model.js";
import type { LiveConnection, StudentConnectionView, StudentOverview, ViewModel } from "../apps/web/src/core/types.js";
import { createLiveSource } from "../apps/web/src/live/source.js";
import type { ConnectionRead } from "../apps/web/src/student-connect.js";
import { fenceOverview } from "../apps/web/src/student-live.js";

// Tue 2026-09-15 10:00 KST: a week with no date the synthetic story uses.
const NOW = new Date("2026-09-15T01:00:00Z");

const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "20261234", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null, ...patch,
});
const UNCONNECTED = view({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null } });
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [
  { id: "2026-2:CSE2010:01", name: "자료구조", schedule: "화 3-4 · 목 3-4", room: "정보과학관 21203" },
  { id: "2026-2:MAT1001:02", name: "선형대수", schedule: "월 5-6", room: null },
  { id: "2026-2:ENG1003:07", name: "대학영어", schedule: null, room: null },
] };

function live(overview: StudentOverview | null, connection: LiveConnection, patch: Partial<LiveModelInput> = {}): ViewModel {
  return buildLiveViewModel({ overview, connection, now: NOW, state: liveInitialState(), analyses: new Map(), ...patch });
}

/** Strings and ids that exist only in the synthetic story (core/fixtures.ts). */
const MARKERS = ["하린", "12/3", "lec13", "퀴즈 3", "데모 데이터 · 합성", "합성", "기말 지도", "7f3a", "탄력성", "07:30", "경제학 기초", "텍스트 분석", "n-ec-quiz", '"noteId":"study"', '"name":"복습 노트 초안"', "s-ec2"];
function assertNoFixture(vm: ViewModel, label: string) {
  const json = JSON.stringify(vm);
  for (const m of MARKERS) assert.ok(!json.includes(m), `${label}: fixture marker ${m}`);
  for (const c of demoFixtures.courses) assert.ok(!json.includes(`"${c.id}"`), `${label}: fixture course id ${c.id}`);
  for (const s of demoFixtures.sources) assert.ok(!json.includes(s.id), `${label}: fixture source ${s.id}`);
  assert.equal(vm.source, "live", label);
  assert.equal(vm.readback, null, label);
  assert.deepEqual(Object.keys(vm.availability).sort(), [...AREAS].sort(), label + ": every area has a flag");
  assert.notEqual(vm.run.verdict, "완료", label + ": never 완료 without a finished collection");
  assert.notEqual(vm.run.phase, "complete", label);
  assert.ok(Number.isFinite(vm.study.percent), label + ": study percent is a number");
  assert.equal(vm.study.state, "none", label + ": no study draft in live");
  assert.ok(vm.courses.every(c => c.newCount === null && c.status !== "collected"), label + ": unread courses say 모름");
  assert.ok(vm.needs.every(n => n.target.kind === "view" && n.target.view === "settings"), label + ": live needs go to settings, never the hand-off sheet");
  assert.equal(vm.run.handoff.phase, "none", label);
  for (const area of ["inbox", "deadlines", "study", "usage", "agent"] as const)
    assert.equal(vm.availability[area].state, "unavailable", `${label}: ${area} has no real source yet`);
  for (const area of AREAS) assert.equal(typeof vm.availability[area].reason, "string");
  for (const area of ["inbox", "deadlines", "study", "usage", "agent"] as const) assert.ok(vm.availability[area].reason.length > 0, area);
  assert.deepEqual([vm.inbox, vm.deadlines, vm.todos, vm.candidates, vm.classes, vm.fleet.subWorkers, vm.proposals], [[], [], [], [], [], [], []]);
  assert.deepEqual(vm.sources, {});
}

test("preview keeps the synthetic story and marks every area ok", () => {
  const vm = buildViewModel({ fixtures: demoFixtures, state: initialState(demoFixtures), analyses: new Map(), readback: null });
  assert.equal(vm.source, "preview");
  assert.deepEqual(Object.keys(vm.availability).sort(), [...AREAS].sort());
  assert.ok(AREAS.every(a => vm.availability[a].state === "ok" && vm.availability[a].reason === ""));
  assert.equal(vm.demoLabel, "데모 데이터 · 합성");
  assert.ok(vm.courses.every(c => Array.isArray(c.meetings)));
  assert.equal(vm.run.session.reason, null);
});

test("signed out (overview 401, unconnected view): one account need to settings, nothing synthetic, mascot waits for the student", () => {
  const vm = live({ status: "sign_in_required" }, UNCONNECTED);
  assertNoFixture(vm, "signed out");
  assert.equal(vm.courses.length, 0);
  assert.equal(vm.availability.courses.state, "unavailable");
  assert.match(vm.availability.courses.reason, /학생 계정/);
  assert.deepEqual(vm.needs.map(n => [n.key, n.rank]), [["account", 1]]);
  assert.equal(vm.run.session.state, "expired");
  assert.equal(vm.mascot.pose, "waiting-you");
  assert.equal(vm.loading, false);
  assert.equal(liveDefaultView({ overview: { status: "sign_in_required" }, connection: UNCONNECTED }), "settings");
  assert.equal(liveDefaultView({ overview: { status: "sign_in_required" }, connection: null }), "settings", "the overview's 401 already decides");
  assert.equal(vm.run.ratio, "—", "no 0/0");
});

test("unconnected while the overview is still loading: settings by default, the account need, never 완료", () => {
  const vm = live(null, UNCONNECTED);
  assertNoFixture(vm, "unconnected");
  assert.equal(vm.needs[0]?.key, "account");
  assert.equal(vm.mascot.pose, "waiting-you");
  assert.equal(liveDefaultView({ overview: null, connection: UNCONNECTED }), "settings");
  assert.equal(liveDefaultView({ overview: null, connection: null }), null, "undecided until something answers");
});

test("connected but verification unavailable, overview 403: session 모름 with the server's reason, oops, courses unavailable", () => {
  const conn = view({ verification: { status: "unavailable", reason: "login verification is unavailable" } });
  const vm = live({ status: "forbidden" }, conn);
  assertNoFixture(vm, "unverified");
  assert.deepEqual([vm.run.session.state, vm.run.session.word, vm.run.session.reason], ["unknown", "모름", "login verification is unavailable"]);
  assert.equal(vm.availability.courses.state, "unavailable");
  assert.equal(vm.needs.length, 1);
  assert.equal(vm.needs[0]?.key, "account");
  assert.equal(vm.mascot.pose, "oops");
  assert.notEqual(vm.mascot.word, "완료");
  assert.equal(liveDefaultView({ overview: { status: "forbidden" }, connection: conn }), "today");
});

test("needs_user_action: the school's reason reaches the need, the session needs a login, the mascot waits for the student", () => {
  const conn = view({ state: "needs_user_action", verification: { status: "needs_user_action", reason: "학교 2단계 인증을 마쳐 주세요" } });
  const vm = live({ status: "forbidden" }, conn);
  assertNoFixture(vm, "needs_user_action");
  assert.match(vm.needs[0]?.why ?? "", /2단계 인증/);
  assert.equal(vm.run.session.state, "expired");
  assert.equal(vm.mascot.pose, "waiting-you");
});

test("verified with a ready overview: real courses with weekday meetings only, honest run, session 유효, no invented clock times", () => {
  const vm = live(READY, view({ collection: { status: "committed", reason: null } }));
  assertNoFixture(vm, "ready");
  assert.deepEqual(vm.courses.map(c => c.name), ["자료구조", "선형대수", "대학영어"]);
  assert.deepEqual(vm.courses.map(c => [c.schedule, c.room]), [["화 3-4 · 목 3-4", "정보과학관 21203"], ["월 5-6", ""], ["", ""]]);
  assert.deepEqual(vm.courses[0]!.meetings, [{ day: 1, dow: "화", period: "3-4" }, { day: 3, dow: "목", period: "3-4" }]);
  assert.match(vm.courses[0]!.next, /^오늘/, "Tuesday: today's class is named by its period");
  assert.ok(vm.courses.every(c => c.statusWord !== "수집됨" && c.collectedAt === "" && c.cost === "$—"));
  assert.equal(vm.availability.courses.state, "ok");
  assert.equal(vm.availability.classes.state, "unavailable");
  assert.match(vm.availability.classes.reason, /교시 시각이 아직 없어요/);
  assert.equal(vm.classes.length, 0);
  const chips = vm.week.allDay.filter(a => a.kind === "class");
  assert.deepEqual(chips.map(a => [a.day, a.courseId]), [[0, "2026-2:MAT1001:02"], [1, "2026-2:CSE2010:01"], [3, "2026-2:CSE2010:01"]]);
  assert.ok(vm.week.allDay.every(a => !/\d{1,2}:\d{2}/.test(a.text)), "no clock time is invented");
  assert.equal(vm.week.events.length, 0);
  assert.equal(vm.week.days.length, 7);
  assert.equal(vm.week.days.filter(d => d.today).length, 1);
  assert.deepEqual([vm.clock.dayIndex, vm.clock.time], [1, "10:00"]);
  assert.equal(vm.run.total, 3);
  for (const status of ["committed", "not_started", "blocked"] as const) {
    const model: ViewModel = live(READY, view({ collection: { status, reason: null } })), r = model.run;
    assert.equal(r.ratio, "모름", `${status}: no per-course result is read, so the collected count is 모름, never a measured 0/3`);
    assert.doesNotMatch(r.ratio, /\d+\/\d+/);
  }
  assert.equal(vm.run.stale, true, "new items stay 모름");
  assert.equal(vm.run.session.state, "valid");
  assert.equal(vm.needs.length, 0);
  assert.equal(vm.mascot.pose, "idle-wave");
  assert.equal(vm.loading, false);
  assert.ok(vm.notes.tree.length === 0 && vm.notes.defaultId === "");
});

test("verified, collection not started or blocked: the need says so, the blocked reason is verbatim, nothing says 완료", () => {
  const start = live(READY, view());
  assert.deepEqual(start.needs.map(n => n.key), ["account"]);
  assert.match(start.needs[0]!.title, /수집/);
  assert.equal(start.mascot.pose, "waiting-you");
  const blocked = live(READY, view({ collection: { status: "blocked", reason: "collector worker_unavailable" } }));
  assertNoFixture(blocked, "blocked");
  assert.match(blocked.needs[0]?.why ?? "", /collector worker_unavailable/);
  assert.equal(blocked.mascot.pose, "oops");
});

test("overview disconnected: the course list is empty, not unavailable, and the session is not claimed valid", () => {
  const vm = live({ status: "disconnected" }, view());
  assertNoFixture(vm, "disconnected");
  assert.equal(vm.availability.courses.state, "empty");
  assert.notEqual(vm.run.session.state, "valid");
});

test("loading: everything read from the server says loading; the connection server down says unavailable", () => {
  const loading = live(null, null);
  assertNoFixture(loading, "loading");
  assert.equal(loading.loading, true);
  assert.equal(loading.availability.courses.state, "loading");
  assert.equal(loading.availability.needs.state, "loading");
  assert.equal(loading.run.session.state, "checking");
  assert.equal(loading.mascot.pose, "reading");
  const down = live({ status: "unavailable" }, "unavailable");
  assertNoFixture(down, "server down");
  assert.equal(down.availability.run.state, "unavailable");
  assert.equal(down.run.session.state, "unknown");
  assert.equal(down.mascot.pose, "oops");
  assert.equal(liveDefaultView({ overview: { status: "unavailable" }, connection: "unavailable" }), "today");
});

test("the student's own local board, notes and materials are real; the live seed is empty, never the fixture map", () => {
  const s = liveInitialState();
  assert.deepEqual([s.board.items, s.board.frames, s.board.arrows, Object.keys(s.notes)], [[], [], [], []]);
  const vm = live(READY, view(), { state: { ...s, passed: ["d.ghost-hint"],
    board: { ...s.board, items: [{ id: "x1", type: "sticky", x: 10, y: 10, color: "mint", rot: 0, text: "내 메모", by: "student" }] } } });
  assert.equal(vm.availability.board.state, "ok");
  assert.equal(vm.board.items[0]?.type === "sticky" && vm.board.items[0].text, "내 메모");
  assert.deepEqual(vm.passed, ["d.ghost-hint"]);
  assert.equal(live(READY, view()).availability.board.state, "empty");
});

test("schedule text parses into weekday meetings only", () => {
  assert.deepEqual(parseMeetings("월 3-4 · 수 5-6"), [{ day: 0, dow: "월", period: "3-4" }, { day: 2, dow: "수", period: "5-6" }]);
  assert.deepEqual(parseMeetings(null), []);
  assert.deepEqual(parseMeetings("시간 미정"), []);
});

test("an account change clears live data at once and a late overview from the old account is dropped", async () => {
  const reads: ((r: ConnectionRead) => void)[] = [];
  const source = createLiveSource({} as HTMLElement, () => new Promise(resolve => { reads.push(resolve); }));
  let changes = 0;
  source.subscribe(() => { changes++; });
  const first = source.load();
  reads[0]!({ kind: "view", view: view() }); await first;
  source.overview(READY);
  assert.equal(source.snapshot().overview?.status, "ready");
  source.account("changing");
  assert.deepEqual(source.snapshot(), { overview: null, connection: null }, "nothing of the old account stays on screen");
  source.overview(READY);
  assert.equal(source.snapshot().overview, null, "a late overview during the change is dropped");
  const stale = source.load();
  source.account("changed");
  const fresh = reads.length - 1;
  reads[1]!({ kind: "view", view: view({ loginId: "old" }) }); await stale;
  assert.equal(source.snapshot().connection, null, "a connection read from before the change is dropped");
  reads[fresh]!({ kind: "view", view: UNCONNECTED }); await Promise.resolve(); await Promise.resolve();
  assert.equal((source.snapshot().connection as StudentConnectionView).state, "unconnected");
  source.overview({ status: "sign_in_required" });
  const vm = live(source.snapshot().overview, source.snapshot().connection);
  assert.ok(!JSON.stringify(vm).includes("자료구조"), "the previous student's courses are gone");
  assert.ok(changes >= 4);
  const unreadable = createLiveSource({} as HTMLElement, async () => ({ kind: "unavailable" }));
  await unreadable.load();
  assert.equal(unreadable.snapshot().connection, "unavailable");
});

test("student-live's overview fence forwards only the latest read and nothing started before an account change", async () => {
  const pending: ((o: StudentOverview) => void)[] = [], seen: StudentOverview[] = [];
  const fence = fenceOverview(() => new Promise(resolve => { pending.push(resolve); }), o => seen.push(o));
  const a = fence.read(), b = fence.read();
  pending[1]!({ status: "disconnected" }); await b;
  pending[0]!(READY); await a;
  assert.deepEqual(seen, [{ status: "disconnected" }], "an older read never overwrites a newer one");
  const c = fence.read();
  fence.invalidate();
  pending[2]!(READY); await c;
  assert.equal(seen.length, 1, "a read started before the account change is dropped");
  const d = fence.read(); pending[3]!(READY); assert.deepEqual(await d, READY, "the timetable still gets its result");
  assert.equal(seen.length, 2);
});

test("the normal URL contacts only its own origin: remote web fonts and imports are dropped from option CSS, local ones stay", async () => {
  const { readFileSync } = await import("node:fs");
  const { withoutRemoteFonts } = await import("../apps/web/src/core/switcher.js");
  const remote = /url\(\s*['"]?(?:[a-z][a-z0-9+.-]*:)?\/\//i;
  const minified = '@import url(https://cdn.example/x.css);@font-face{font-family:A;src:url(https://cdn.jsdelivr.net/a.woff2)format("woff2");font-display:swap}'
    + '@font-face{font-family:B;src:url(//cdn.jsdelivr.net/b.woff2)}@font-face{font-family:L;src:url(data:font/woff2;base64,AAAA)}.x{font-family:A,L,sans-serif;color:red}';
  const out = withoutRemoteFonts(minified);
  assert.doesNotMatch(out, remote, "no remote url() is left");
  assert.match(out, /@font-face\{font-family:L;src:url\(data:font\/woff2;base64,AAAA\)\}/, "an inlined font stays");
  assert.match(out, /\.x\{font-family:A,L,sans-serif;color:red\}/, "ordinary rules stay; the stack falls back");
  for (const file of ["a/css/fonts.css", "b/css/tokens.css", "c/css/fonts.css", "d/css/fonts.css"]) {
    const css = readFileSync(new URL(`../apps/web/src/options/${file}`, import.meta.url), "utf8");
    assert.match(css, remote, `${file} loads remote fonts in preview`);
    assert.doesNotMatch(withoutRemoteFonts(css), remote, `${file}: nothing remote is left for live`);
  }
});
