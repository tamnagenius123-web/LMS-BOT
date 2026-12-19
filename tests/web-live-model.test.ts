// DP03.2: the normal URL's ViewModel comes only from the student's real sources (GET /api/student/overview through
// student-live's single read, GET /api/student/connection) plus the student's own local edits. Anything without a
// real source is an honest empty or unavailable state; no synthetic fixture value may render as real (LIVE-01B).
import assert from "node:assert/strict";
import test from "node:test";
import { initialState, liveInitialState } from "../apps/web/src/core/actions.js";
import { demoFixtures } from "../apps/web/src/core/fixtures.js";
import { AREAS, buildLiveViewModel, LIVE_CAPABILITIES, liveDefaultView, livePhase, liveReadback, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import { buildViewModel } from "../apps/web/src/core/model.js";
import type { LiveConnection, StudentConnectionView, StudentOverview, ViewModel } from "../apps/web/src/core/types.js";
import { createLiveSource } from "../apps/web/src/live/source.js";
import { describeConnection, parseConnectionView, type ConnectionRead } from "../apps/web/src/student-connect.js";
import { fenceOverview } from "../apps/web/src/student-live.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";

// Tue 2026-09-15 10:00 KST: a week with no date the synthetic story uses.
const NOW = new Date("2026-09-15T01:00:00Z");

const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "synthetic-student-a", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null, ...patch,
});
const UNCONNECTED = view({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null } });
// The overview's structured meetings (U29.2) under an unspecified period table: weekday and period wording only.
const untimed = (dayOfWeek: "mon" | "tue" | "thu", periodText: string, room: string | null = null) => ({ dayOfWeek, periodText, room, start: null, end: null });
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [
  { id: "2026-2:CSE2010:01", name: "자료구조", schedule: "화 3-4 · 목 3-4", room: "정보과학관 21203",
    meetings: [untimed("tue", "3-4", "정보과학관 21203"), untimed("thu", "3-4", "정보과학관 21203")] },
  { id: "2026-2:MAT1001:02", name: "선형대수", schedule: "월 5-6", room: null, meetings: [untimed("mon", "5-6")] },
  { id: "2026-2:ENG1003:07", name: "대학영어", schedule: null, room: null, meetings: [] },
] };

test("candidate reads start only for verified courses and a late reply cannot populate the next account", async () => {
  let finish!: () => void;
  let request: AbortSignal | undefined;
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: view() }), (keys, signal) => {
    assert.deepEqual(keys, READY.status === "ready" ? READY.courses.map(c => c.id) : []);
    request = signal;
    return new Promise(resolve => { finish = () => resolve({ rows: [], unreadCourses: 0 }); });
  });
  source.overview(READY);
  assert.equal(request, undefined);
  await source.load();
  assert.equal(source.snapshot().courseDates?.state, "loading");
  source.account("changing");
  finish(); await Promise.resolve();
  assert.ok((request as AbortSignal | undefined)?.aborted);
  assert.equal(source.snapshot().courseDates, undefined);
});

test("a student account change fences the pending calendar page before its old response arrives", async () => {
  let deliver!: (response: Response) => void;
  let calendarRequests = 0;
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: view() }),
    async () => ({ rows: [], unreadCourses: 0 }), async () => ({ status: "unavailable" }), async url => {
      if (url !== "/api/student/calendar") return Response.json({ drafts: [], cursor: null });
      calendarRequests++;
      return new Promise<Response>(resolve => { deliver = resolve; });
    });
  source.overview(READY);
  await source.load();
  source.calendarPage?.("first");
  assert.equal(source.snapshot().appliedCalendar?.state, "loading");
  source.account("changing");
  source.calendarPage?.("refresh");
  assert.equal(calendarRequests, 1);
  deliver(Response.json({ events: [], cursor: "old-account", pending: true }));
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(source.snapshot().appliedCalendar, undefined);
});

function live(overview: StudentOverview | null, connection: LiveConnection, patch: Partial<LiveModelInput> = {}): ViewModel {
  return buildLiveViewModel({ overview, connection, now: NOW, state: liveInitialState(), analyses: new Map(), ...patch });
}

test("the timetable shows the stored revision time in Korea, independently of the collection round", () => {
  const overview = { ...READY, updatedAt: "2026-09-13T16:45:00Z" } as const;
  const model = live(overview, view({ updatedAt: "2026-09-15T01:00:00Z" }));
  for (const area of ["courses", "classes", "calendar"] as const) {
    assert.match(model.availability[area].reason, /시간표 기준 2026-09-14 01:45 KST/);
  }
  assert.equal(model.run.window, "—");
  for (const current of [live(READY, view()), live(null, view()), live(overview, UNCONNECTED)]) {
    assert.doesNotMatch(current.availability.calendar.reason, /시간표 기준/);
  }
});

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
  // DP03.3: an account need opens the connection gate in place; a retry need goes to the settings view; never the hand-off sheet.
  assert.ok(vm.needs.every(n => n.key === "account" ? n.target.kind === "connect" : n.key === "retry" && n.target.kind === "view" && n.target.view === "settings"),
    label + ": account needs → connect, retry needs → settings");
  assert.ok(vm.needs.every(n => n.key !== "account" || !/설정/.test(n.primary + n.meta)), label + ": an account need's words do not send the student to 설정");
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

test("signed out (overview 401, unconnected view): one account need to the gate, today by default, nothing synthetic, mascot waits for the student", () => {
  const vm = live({ status: "sign_in_required" }, UNCONNECTED);
  assertNoFixture(vm, "signed out");
  assert.equal(vm.courses.length, 0);
  assert.equal(vm.availability.courses.state, "unavailable");
  assert.match(vm.availability.courses.reason, /학생 계정/);
  assert.deepEqual(vm.needs.map(n => [n.key, n.rank]), [["account", 1]]);
  assert.equal(vm.run.session.state, "expired");
  assert.equal(vm.mascot.pose, "waiting-you");
  assert.equal(vm.loading, false);
  // DP03.3: a first visit stands on today (the onboarding stage opens over it), not on settings.
  assert.equal(liveDefaultView({ overview: { status: "sign_in_required" }, connection: UNCONNECTED }), "today");
  assert.equal(liveDefaultView({ overview: { status: "sign_in_required" }, connection: null }), "today", "the overview's 401 already decides");
  assert.deepEqual(vm.needs[0]!.target, { kind: "connect" });
  assert.equal(vm.run.ratio, "—", "no 0/0");
});

test("unconnected while the overview is still loading: today by default, the account need, never 완료", () => {
  const vm = live(null, UNCONNECTED);
  assertNoFixture(vm, "unconnected");
  assert.equal(vm.needs[0]?.key, "account");
  assert.equal(vm.mascot.pose, "waiting-you");
  assert.equal(liveDefaultView({ overview: null, connection: UNCONNECTED }), "today");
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
  assert.deepEqual(vm.courses[0]!.meetings, [{ day: 1, dow: "화", period: "3-4", room: "정보과학관 21203", start: null, end: null },
    { day: 3, dow: "목", period: "3-4", room: "정보과학관 21203", start: null, end: null }]);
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

test("verified, collection not started or blocked: the need says so, a Korean blocked reason is verbatim, a code is not shown, nothing says 완료", () => {
  const start = live(READY, view());
  assert.deepEqual(start.needs.map(n => n.key), ["account"]);
  assert.match(start.needs[0]!.title, /수집/);
  assert.equal(start.mascot.pose, "waiting-you");
  const korean = "수집 서비스와 현재 로그인 연결을 확인할 수 없어요. 잠시 후 다시 시도해 주세요.";
  const blocked = live(READY, view({ collection: { status: "blocked", reason: korean } }));
  assertNoFixture(blocked, "blocked");
  assert.equal(blocked.needs[0]?.why, korean, "the gateway's own Korean reason is shown as it is");
  assert.equal(blocked.mascot.pose, "oops");
  // student-connect hides internal collector codes on the same screen (web-student-connect.test.ts); the need does too.
  const code = live(READY, view({ collection: { status: "blocked", reason: "worker_unavailable" } }));
  assert.doesNotMatch(code.needs[0]?.why ?? "", /worker_unavailable/);
  assert.match(code.needs[0]?.why ?? "", /수집을 마치지 못했어요/);
  const source = live(READY, view({ collection: { status: "blocked", reason: "source_unavailable" } }));
  assert.match(source.needs[0]?.why ?? "", /학교 자료에 접근하지 못했어요/);
});

test("overview disconnected: no timetable exists yet, so the course count is 모름 (unavailable), never a counted 0과목", () => {
  const vm = live({ status: "disconnected" }, view());
  assertNoFixture(vm, "disconnected");
  assert.equal(vm.availability.courses.state, "unavailable", "options print N과목 only for ok/empty; empty means a collected timetable with no course");
  assert.match(vm.availability.courses.reason, /LMS가 아직 연결되지 않았어요/);
  assert.notEqual(vm.run.session.state, "valid");
  assert.equal(vm.run.ratio, "—");
  assert.doesNotMatch(vm.run.summary, /0과목/);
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

test("the schedule string is display text only: meetings come from the overview's structured meetings", () => {
  const vm = live({ ...READY, courses: [{ ...READY.courses[0]!, meetings: undefined }] } as StudentOverview, view());
  assert.deepEqual(vm.courses[0]!.meetings, [], "a course without structured meetings has none; its schedule text is not re-parsed");
  assert.equal(vm.courses[0]!.schedule, "화 3-4 · 목 3-4");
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
  // Option C ships its own faces (tests/web-c-fonts.test.ts); the other options still load theirs from jsDelivr in preview.
  for (const file of ["a/css/fonts.css", "b/css/tokens.css", "d/css/fonts.css"]) {
    const css = readFileSync(new URL(`../apps/web/src/options/${file}`, import.meta.url), "utf8");
    assert.match(css, remote, `${file} loads remote fonts in preview`);
    assert.doesNotMatch(withoutRemoteFonts(css), remote, `${file}: nothing remote is left for live`);
  }
});

// ---------- DP03.2 round 2: main's awaiting_collection and collection.result ----------

const OVERVIEWS: (StudentOverview | null)[] = [null, READY, { status: "ready", courses: [], updatedAt: null }, { status: "sign_in_required" },
  { status: "disconnected" }, { status: "awaiting_collection" }, { status: "reauth_required" }, { status: "forbidden" }, { status: "unavailable" }];
const CONNECTIONS: LiveConnection[] = [null, "unavailable", UNCONNECTED, view(), view({ collection: { status: "blocked", reason: null } }),
  view({ collection: { status: "committed", reason: null } }), view({ verification: { status: "unavailable", reason: null } }),
  view({ state: "failed", verification: { status: "rejected", reason: null } }),
  view({ state: "needs_user_action", verification: { status: "needs_user_action", reason: null } })];
const AV_STATES = new Set(["ok", "empty", "loading", "unavailable"]);

test("every overview status (main added awaiting_collection) with every connection builds a model: no TypeError, every area flagged", () => {
  // Root of the auditor's 'Cannot read properties of undefined (reading 'state')': coursesAvailability had no case for a
  // status main added, returned undefined, and `coursesAv.state` threw inside buildLiveViewModel for all four options.
  for (const o of OVERVIEWS) for (const c of CONNECTIONS) {
    const label = `${o?.status ?? "null"} × ${c === null || c === "unavailable" ? String(c) : `${c.state}/${c.verification.status}/${c.collection.status}`}`;
    let vm: ViewModel | undefined;
    assert.doesNotThrow(() => { vm = live(o, c); }, label);
    assert.deepEqual(Object.keys(vm!.availability).sort(), [...AREAS].sort(), label);
    for (const a of AREAS) {
      assert.ok(AV_STATES.has(vm!.availability[a].state), `${label}: ${a} state`);
      assert.equal(typeof vm!.availability[a].reason, "string", `${label}: ${a} reason`);
    }
    assert.equal(typeof vm!.run.session.word, "string", label);
    assert.ok(vm!.mascot.word.length > 0, label);
    assertNoFixture(vm!, label);
  }
});

test("awaiting_collection (verified session, no stored timetable): session valid, one need to the gate, count 모름, today by default", () => {
  const AWAIT: StudentOverview = { status: "awaiting_collection" };
  // The gateway answers awaiting_collection only for a session issued after a verified school login (#753:
  // studentMemoryVerified) whose timetable read model is still absent (workers/gateway/src/student-overview.ts).
  const vm = live(AWAIT, view());
  assertNoFixture(vm, "awaiting");
  assert.deepEqual([vm.run.session.state, vm.run.session.word], ["valid", "유효"], "the school login was verified; nothing says it lapsed");
  assert.equal(vm.availability.courses.state, "unavailable", "no timetable yet: a course count is 모름, not 0");
  assert.match(vm.availability.courses.reason, /아직 저장된 시간표가 없어요/);
  assert.match(vm.availability.courses.reason, /수집/);
  assert.equal(vm.availability.calendar.state, "unavailable");
  assert.equal(vm.courses.length, 0);
  assert.equal(vm.run.ratio, "—");
  assert.match(vm.run.summary, /아직 저장된 시간표가 없어요/);
  assert.doesNotMatch(vm.run.summary, /0과목/);
  assert.equal(vm.needs.length, 1);
  assert.equal(vm.needs[0]!.key, "account");
  assert.match(vm.needs[0]!.title + vm.needs[0]!.primary, /수집/);
  assert.match(vm.needs[0]!.why, /아직 저장된 시간표가 없어요/, "the same fact student-live states in the account panel");
  assert.deepEqual(vm.needs[0]!.target, { kind: "connect" }, "the gate holds the explicit first-read button");
  assert.equal(vm.mascot.pose, "waiting-you");
  assert.equal(vm.availability.needs.state, "ok");
  assert.equal(liveDefaultView({ overview: AWAIT, connection: view() }), "today", "connected: today, whose account slot holds the collect button");
  assert.equal(vm.loading, false);

  const requested = live(AWAIT, view({ collection: { status: "committed", reason: null } }));
  assertNoFixture(requested, "awaiting committed");
  assert.equal(requested.run.verdict, "요청됨 · 결과 모름");
  assert.deepEqual(requested.needs.map(n => n.key), ["retry"], "requested but still nothing stored: retry is the student's move");
  assert.match(requested.needs[0]!.title, /아직 저장된 시간표가 없어요/);
  assert.equal(requested.needs[0]!.target.kind === "view" && requested.needs[0]!.target.view, "settings");
  assert.equal(requested.mascot.pose, "waiting-you");
  assert.notEqual(requested.mascot.word, "연결됨");

  const blocked = live(AWAIT, view({ collection: { status: "blocked", reason: null } }));
  assert.deepEqual(blocked.needs.map(n => n.key), ["retry"]);
  assert.equal(blocked.mascot.pose, "oops");
  assert.equal(blocked.run.phase, "failed");
});

const REF = { tenantId: "app:synthetic", artifactId: "synthetic/collection/r1", revisionId: "1" };
const [K0, K1, K2] = READY.status === "ready" ? READY.courses.map(c => c.id) as [string, string, string] : ["", "", ""];
function round(status: StudentCollectionResult["status"], courses: StudentCollectionResult["courses"]): StudentCollectionResult {
  return { roundId: "r1", sequence: 1, snapshotRef: REF, status, courses };
}
/** The view exactly as the gateway records it (status from the round, reason null), checked by student-connect's parser. */
function withRound(result: StudentCollectionResult, patch: Partial<StudentConnectionView["collection"]> = {}): StudentConnectionView {
  const v = view({ collection: { status: result.status === "collected" ? "committed" : "blocked", reason: null, result, ...patch } });
  assert.deepEqual(parseConnectionView(JSON.parse(JSON.stringify(v))), v, "a wire-valid connection view");
  return v;
}
const FAULT_TEXT = { source_unavailable: "학교 자료에 접근하지 못했어요", request_budget_exhausted: "오늘 수집할 수 있는 양을 모두 사용했어요",
  page_limit_reached: "남은 자료는 다음 수집에서 이어서 확인할 수 있어요", reauth_required: "학교 로그인을 다시 확인해 주세요" } as const;

/** The live model and the embedded account panel (student-connect describeConnection) say the same thing on one screen. */
function assertAgrees(vm: ViewModel, v: StudentConnectionView, label: string) {
  // The panel names courses by the timetable (DP04.5); the live model's courses are that timetable.
  const p = describeConnection(v, "session", key => vm.courses.find(c => c.id === key)?.name);
  assert.ok(vm.run.summary.startsWith(p.headline.replace(/\.$/, "")), `${label}: run summary «${vm.run.summary}» starts with the panel's «${p.headline}»`);
  for (const c of vm.courses) {
    const line = p.lines.find(l => l.startsWith(`${c.name}: `));
    if (!line) { assert.equal(c.statusWord, "결과 모름", `${label}: ${c.name} is not in the round`); continue; }
    assert.ok(line.startsWith(`${c.name}: ${c.statusWord}`), `${label}: ${c.name} «${c.statusWord}» vs panel «${line}»`);
    const fault = /— (.+)$/.exec(line)?.[1];
    if (fault) assert.ok(c.caption.includes(fault.replace(/\.$/, "").split(". ")[0]!), `${label}: ${c.name} caption carries the fault`);
  }
}
function assertNoNewCounts(vm: ViewModel, label: string) {
  assert.ok(vm.courses.every(c => c.newCount === null), `${label}: new items stay 모름 per course`);
  assert.equal(vm.availability.inbox.state, "unavailable", `${label}: the round does not make notices readable`);
  assert.deepEqual([vm.inbox.length, vm.inboxTotal], [0, 0], label);
  assert.equal(vm.run.stale, true, label);
  assert.doesNotMatch(JSON.stringify([vm.run, vm.courses]), /새 항목 \d|새로 \d|\d+건/, `${label}: no new-notice count is claimed`);
}

test("collection.result collected: 수집 완료 per course and for the run (a persisted round), new items still 모름, no need", () => {
  const v = withRound(round("collected", [{ courseKey: K0, status: "collected" }, { courseKey: K1, status: "collected" }, { courseKey: K2, status: "collected" }]));
  const vm = live(READY, v);
  assertAgrees(vm, v, "collected");
  assertNoNewCounts(vm, "collected");
  assert.deepEqual(vm.courses.map(c => [c.status, c.statusWord, c.tone]), Array(3).fill(["collected", "수집 완료", "ok"]));
  assert.deepEqual([vm.run.verdict, vm.run.phase, vm.run.ratio, vm.run.collected, vm.run.counts.collected], ["수집 완료", "complete", "3/3", 3, 3]);
  assert.equal(vm.needs.length, 0);
  assert.equal(vm.run.session.state, "valid");
  assert.deepEqual([vm.mascot.pose, vm.mascot.word], ["done", "수집 완료"]);
  assert.doesNotMatch(vm.availability.run.reason, /과목별 결과는 아직 연결 전/, "per-course results are read now");
  assert.ok(vm.courses.every(c => /새 항목 모름/.test(c.caption)));
});

test("collection.result partial: per-course words match the panel, a course outside the round is 결과 모름, failed courses get one retry need", () => {
  const v = withRound(round("partial", [{ courseKey: K0, status: "collected" }, { courseKey: K1, status: "failed", fault: "source_unavailable" },
    { courseKey: "2026-2/PHY1001/01", status: "collected" }]));
  const vm = live(READY, v);
  assertAgrees(vm, v, "partial");
  assertNoNewCounts(vm, "partial");
  assert.deepEqual(vm.courses.map(c => [c.status, c.statusWord, c.tone]),
    [["collected", "수집 완료", "ok"], ["failed", "수집 실패", "fail"], ["queued", "결과 모름", "queue"]]);
  assert.match(vm.courses[1]!.caption, new RegExp(FAULT_TEXT.source_unavailable));
  assert.match(vm.courses[2]!.caption, /이번 수집 결과에 없어요/);
  assert.match(vm.run.summary, /^일부 과목의 수집을 마쳤어요/);
  assert.deepEqual([vm.run.phase, vm.run.ratio, vm.run.counts.failed, vm.run.counts.queued], ["partial", "1/3", 1, 1]);
  assert.deepEqual(vm.needs.map(n => [n.key, n.target.kind === "view" && n.target.view]), [["retry", "settings"]]);
  assert.match(vm.needs[0]!.primary, /실패한 과목 다시 수집/);
  assert.equal(vm.mascot.pose, "oops");
  assert.equal(vm.run.session.state, "valid");
  // a partial round with nothing collected is worded as the panel words it
  const none = withRound(round("partial", [{ courseKey: K0, status: "failed", fault: "page_limit_reached" }]));
  const nvm = live(READY, none);
  assertAgrees(nvm, none, "partial, none collected");
  assert.doesNotMatch(nvm.run.summary + nvm.run.verdict, /마쳤|완료/);
});

test("collection.result awaiting-auth: 로그인 확인 필요 per course, the session needs a login, one account need to the gate", () => {
  const courses = [K0, K1, K2].map(courseKey => ({ courseKey, status: "awaiting-auth" as const, fault: "reauth_required" as const }));
  const v = withRound(round("awaiting-auth", courses));
  const vm = live(READY, v);
  assertAgrees(vm, v, "awaiting-auth");
  assertNoNewCounts(vm, "awaiting-auth");
  assert.deepEqual(vm.courses.map(c => [c.status, c.statusWord, c.tone]), Array(3).fill(["awaiting-auth", "로그인 확인 필요", "need"]));
  assert.equal(vm.run.verdict, "로그인 확인 필요");
  assert.equal(vm.run.phase, "stopped");
  assert.equal(vm.run.session.state, "expired");
  assert.deepEqual(vm.needs.map(n => [n.key, n.target.kind]), [["account", "connect"]]);
  assert.match(vm.needs[0]!.primary, /로그인 다시 확인/);
  assert.equal(vm.run.handoff.phase, "none", "never the synthetic hand-off sheet");
  assert.equal(vm.mascot.pose, "waiting-you");
});

test("collection.result failed, and a failed new attempt over a retained round: 수집 실패 / 수집을 마치지 못했어요, the old round is labelled 이전", () => {
  const v = withRound(round("failed", [{ courseKey: K0, status: "failed", fault: "request_budget_exhausted" }, { courseKey: K1, status: "failed" },
    { courseKey: K2, status: "failed", fault: "page_limit_reached" }]));
  const vm = live(READY, v);
  assertAgrees(vm, v, "failed");
  assertNoNewCounts(vm, "failed");
  assert.deepEqual([vm.run.verdict, vm.run.phase, vm.run.ratio], ["수집 실패", "failed", "0/3"]);
  assert.match(vm.courses[0]!.caption, new RegExp(FAULT_TEXT.request_budget_exhausted));
  assert.deepEqual(vm.needs.map(n => n.key), ["retry"]);
  assert.equal(vm.mascot.pose, "oops");

  const previous = round("collected", [{ courseKey: K0, status: "collected" }, { courseKey: K1, status: "collected" }, { courseKey: K2, status: "collected" }]);
  const retained = withRound(previous, { status: "blocked", reason: "source_unavailable" });
  const rvm = live(READY, retained);
  assertAgrees(rvm, retained, "retained");
  assertNoNewCounts(rvm, "retained");
  assert.match(rvm.run.summary, /^수집을 마치지 못했어요/);
  assert.equal(rvm.run.phase, "failed");
  assert.notEqual(rvm.run.verdict, "수집 완료", "the latest attempt failed");
  assert.notEqual(rvm.mascot.pose, "done");
  assert.ok(rvm.courses.every(c => c.statusWord === "수집 완료" && /이전 수집 결과/.test(c.caption)), "the retained round is the previous one");
  assert.deepEqual(rvm.needs.map(n => n.key), ["retry"]);
  assert.match(rvm.needs[0]!.why, /학교 자료에 접근하지 못했어요/);
  assert.doesNotMatch(rvm.needs[0]!.why, /source_unavailable/);
});

test("committed without a result stays 요청됨 · 결과 모름; a result is ignored until the school login is verified", () => {
  const vm = live(READY, view({ collection: { status: "committed", reason: null } }));
  assert.equal(vm.run.verdict, "요청됨 · 결과 모름");
  assert.equal(vm.run.ratio, "모름");
  assert.ok(vm.courses.every(c => c.statusWord === "결과 모름" && c.status === "queued"));
  assert.notEqual(vm.run.phase, "complete");
  assert.notEqual(vm.mascot.pose, "done");
  const stored = withRound(round("collected", [{ courseKey: K0, status: "collected" }]));
  const unverified = live(READY, { ...stored, verification: { status: "unavailable", reason: null } });
  assert.ok(unverified.courses.every(c => c.status === "queued" && c.statusWord !== "수집 완료"), "an unverified login does not vouch for a stored round");
  assert.notEqual(unverified.run.phase, "complete");
});

test("needsCount: options print it instead of needs.length — 확인 중 while checking, a live 0 is not a measured 0, preview counts everything", () => {
  const checking = live(null, null);
  assert.equal(checking.availability.needs.state, "loading");
  assert.deepEqual([checking.needsCount.n, checking.needsCount.clear, checking.needsCount.complete], [null, false, false]);
  assert.equal(checking.needsCount.badge, "확인 중");
  assert.match(checking.needsCount.phrase, /확인 중/);
  assert.doesNotMatch(checking.needsCount.badge + checking.needsCount.phrase, /0|없/);

  // verified, but the overview has not answered: whether a timetable need exists is still unknown
  const half = live(null, view({ collection: { status: "committed", reason: null } }));
  assert.equal(half.availability.needs.state, "loading");
  assert.equal(half.needsCount.n, null);

  const v = withRound(round("collected", [{ courseKey: K0, status: "collected" }, { courseKey: K1, status: "collected" }, { courseKey: K2, status: "collected" }]));
  const ready = live(READY, v);
  assert.equal(ready.needs.length, 0);
  assert.equal(ready.availability.needs.state, "empty");
  assert.match(ready.availability.needs.reason, /계정/);
  assert.match(ready.availability.needs.reason, /이 목록에 모으지 않아요/, "the live queue covers account actions only (DP04.42)");
  assert.deepEqual([ready.needsCount.n, ready.needsCount.complete, ready.needsCount.clear], [0, false, false]);
  assert.notEqual(ready.needsCount.badge, "0");
  assert.doesNotMatch(ready.needsCount.phrase, /필요해요 0|필요해요 없음|^없어요/);
  assert.match(ready.needsCount.phrase, /모름/);

  const one = live({ status: "sign_in_required" }, UNCONNECTED);
  assert.deepEqual([one.needsCount.n, one.needsCount.badge, one.needsCount.clear, one.needsCount.complete], [1, "1", false, false]);
  assert.match(one.needsCount.phrase, /1/);

  const story = buildViewModel({ fixtures: demoFixtures, state: initialState(demoFixtures), analyses: new Map(), readback: null });
  assert.deepEqual([story.needsCount.n, story.needsCount.badge, story.needsCount.complete], [story.needs.length, String(story.needs.length), true]);
  assert.equal(story.needsCount.clear, story.needs.length === 0);
  const empty = buildViewModel({ fixtures: demoFixtures, state: { ...initialState(demoFixtures), review: "empty" }, analyses: new Map(), readback: null });
  assert.equal(empty.needs.length, 0);
  assert.deepEqual([empty.needsCount.badge, empty.needsCount.clear, empty.needsCount.phrase], ["0", true, "필요해요 없음"]);
});

// ---------- DP03.2 r2 integrator: option lanes' core_requests ----------
const ALL_COLLECTED = () => round("collected", [{ courseKey: K0, status: "collected" }, { courseKey: K1, status: "collected" }, { courseKey: K2, status: "collected" }]);
const PARTIAL = () => withRound(round("partial", [{ courseKey: K0, status: "collected" }, { courseKey: K1, status: "failed", fault: "source_unavailable" },
  { courseKey: "2026-2/PHY1001/01", status: "awaiting-auth", fault: "reauth_required" }]));
/** What options a–d cut out of the caption by hand before r2 (b liveWhy, a captionDetail). */
const handDetail = (c: ViewModel["courses"][number]) => c.caption.split(" · ").filter(p => p !== c.statusWord && p !== "새 항목 모름").join(" · ");

test("run.round says whether a measured round backs the ratio (options a–d parsed run.ratio for it): null without one, retained for 이전", () => {
  assert.equal(live(READY, view({ collection: { status: "committed", reason: null } })).run.round, null, "committed, no result: 모름");
  assert.equal(live(null, null).run.round, null);
  assert.equal(live({ status: "awaiting_collection" }, view()).run.round, null, "no timetable");
  assert.equal(live({ status: "ready", courses: [], updatedAt: null }, withRound(ALL_COLLECTED())).run.round, null, "a round over no timetable course measures nothing ('—')");
  assert.deepEqual(live(READY, PARTIAL()).run.round, { retained: false });
  assert.deepEqual(live(READY, withRound(ALL_COLLECTED())).run.round, { retained: false });
  assert.deepEqual(live(READY, withRound(ALL_COLLECTED(), { status: "blocked", reason: "source_unavailable" })).run.round, { retained: true });
  const stored = withRound(ALL_COLLECTED());
  assert.equal(live(READY, { ...stored, verification: { status: "unavailable", reason: null } }).run.round, null, "an unverified login does not vouch for it");
  // The flag agrees with the ratio wording the options used to parse, over every overview × connection pairing.
  for (const o of OVERVIEWS) for (const c of [...CONNECTIONS, PARTIAL(), stored, withRound(ALL_COLLECTED(), { status: "blocked", reason: "x" })]) {
    const r = live(o, c).run;
    assert.equal(r.round !== null, /^(이전 )?\d+\/\d+$/.test(r.ratio), `${JSON.stringify(o)?.slice(0, 40)}: round vs ratio ${r.ratio}`);
    assert.equal(r.round?.retained ?? false, r.ratio.startsWith("이전 "));
  }
  // Preview: the story's run is always measured (its ratio is always n/t) and never a retained round.
  const story = buildViewModel({ fixtures: demoFixtures, state: initialState(demoFixtures), analyses: new Map(), readback: null });
  assert.deepEqual(story.run.round, { retained: false });
  for (const review of ["auth", "empty", "loading", "error"] as const)
    assert.deepEqual(buildViewModel({ fixtures: demoFixtures, state: { ...initialState(demoFixtures), review }, analyses: new Map(), readback: null }).run.round, { retained: false }, review);
});

test("course.detail is the course's own reason (fault, 이전 수집 결과, why there is no result) without the status word or 새 항목 모름", () => {
  const vm = live(READY, PARTIAL());
  assert.deepEqual(vm.courses.map(c => c.detail), ["", "학교 자료에 접근하지 못했어요", "이번 수집 결과에 없어요"]);
  const retained = live(READY, withRound(ALL_COLLECTED(), { status: "blocked", reason: "source_unavailable" }));
  assert.ok(retained.courses.every(c => c.detail === "이전 수집 결과"));
  assert.deepEqual(live(READY, view({ collection: { status: "blocked", reason: null } })).courses.map(c => c.detail), Array(3).fill("수집이 막혔어요"));
  assert.deepEqual(live(READY, view()).courses.map(c => c.detail), ["", "", ""], "not started: the word says it all");
  for (const o of OVERVIEWS) for (const c of [...CONNECTIONS, PARTIAL(), withRound(ALL_COLLECTED()), withRound(ALL_COLLECTED(), { status: "blocked", reason: "x" })])
    for (const course of live(o, c).courses) assert.equal(course.detail, handDetail(course), `${course.name}: «${course.caption}»`);
  const story = buildViewModel({ fixtures: demoFixtures, state: initialState(demoFixtures), analyses: new Map(), readback: null });
  assert.ok(story.courses.every(c => c.detail === ""), "preview: the caption is the story's own line");
});

test("the live 수집 기록 (ctx.ui.renderReadback) prints the stored round, never '아직 연결 전' next to it", () => {
  const vm = live(READY, PARTIAL()), rb = liveReadback(vm);
  assert.equal(rb.headline, "일부 수집 · 1/3");
  assert.deepEqual(rb.lines, ["자료구조 · 수집 완료", "선형대수 · 수집 실패 — 학교 자료에 접근하지 못했어요", "대학영어 · 결과 모름 — 이번 수집 결과에 없어요"]);
  assert.doesNotMatch(rb.note, /과목별 결과는 아직 연결 전|기록을 읽어 오는 기능은 아직 연결 전/);
  const retained = liveReadback(live(READY, withRound(ALL_COLLECTED(), { status: "blocked", reason: "source_unavailable" })));
  assert.equal(retained.headline, "수집 실패 · 이전 3/3");
  assert.ok(retained.lines.every(l => l.endsWith("수집 완료 — 이전 수집 결과")));
  const none = liveReadback(live(READY, view({ collection: { status: "committed", reason: null } })));
  assert.equal(none.headline, null);
  assert.deepEqual(none.lines, []);
  assert.match(none.note, /저장된 수집 기록이 없어 수집 시각과 과목별 결과는 모름/);
  assert.doesNotMatch(none.note, /과목별 결과는 아직 연결 전/, "the result channel exists (collection.result); only a stored round is missing");
  assert.equal(liveReadback(live(null, null)).note, "수집 상태를 확인하고 있어요");
  assert.match(liveReadback(live({ status: "sign_in_required" }, UNCONNECTED)).note, /연결하기 전/);
});

// ---------- DP03.2 r2 repair: a stored round speaks for the timetable only through the courses it covers ----------
// Audit r2 (truthfulness): a round over none of the timetable's courses — last term's round after a term rollover, or
// any round before a timetable is stored — rendered '수집 완료 · 0/3' with the done mascot in all four options.
const OLD = "2025-1:OLD0001:01";
const ROUND_SHAPES: StudentConnectionView[] = [
  withRound(ALL_COLLECTED()), PARTIAL(), withRound(ALL_COLLECTED(), { status: "blocked", reason: "source_unavailable" }),
  withRound(round("collected", [{ courseKey: OLD, status: "collected" }])),
  withRound(round("collected", [{ courseKey: K0, status: "collected" }])),
  withRound(round("partial", [{ courseKey: K0, status: "failed", fault: "source_unavailable" }, { courseKey: OLD, status: "collected" }])),
  withRound(round("partial", [{ courseKey: OLD, status: "collected" }, { courseKey: "2025-1:OLD0002:01", status: "failed" }])),
  withRound(round("awaiting-auth", [{ courseKey: OLD, status: "awaiting-auth", fault: "reauth_required" }])),
  withRound(round("failed", [{ courseKey: OLD, status: "failed" }])),
  withRound(round("collected", [{ courseKey: OLD, status: "collected" }]), { status: "blocked", reason: "source_unavailable" }),
];
/** Any word that says the timetable's collection finished, in whole or in part. */
const DONE_WORDS = /수집 완료|수집이 완료|완료|마쳤|일부 수집/;

test("a stored round over none of the timetable's courses is not this timetable's run: never 수집 완료, done or a measured 0/n", () => {
  const nomatch = withRound(round("collected", [{ courseKey: OLD, status: "collected" }]));
  const vm = live(READY, nomatch);
  assertNoNewCounts(vm, "nomatch");
  assert.equal(vm.run.round, null, "it measures none of these courses");
  assert.equal(vm.run.ratio, "모름");
  assert.notEqual(vm.run.phase, "complete");
  assert.doesNotMatch(vm.run.verdict + " " + vm.run.label + " " + vm.run.summary, DONE_WORDS);
  assert.notEqual(vm.mascot.pose, "done");
  assert.doesNotMatch(vm.mascot.word, /완료/);
  assert.match(vm.run.summary, /저장된 수집 기록에 이 시간표의 과목이 없어요/, "says why the panel's round is not this timetable's");
  assert.ok(vm.courses.every(c => c.status === "queued" && c.statusWord === "결과 모름" && c.detail === "이번 수집 결과에 없어요"));
  assert.equal(liveReadback(vm).headline, null);
  assert.doesNotMatch(vm.availability.run.reason, /저장된 수집 기록이 없어/, "there is a stored round; it covers none of these courses");
  assert.equal(vm.run.session.state, "valid");
  assert.equal(vm.needs.length, 0);

  // no timetable to cover (awaiting_collection after a term rollover, an empty timetable, the overview down or unread)
  for (const o of [{ status: "awaiting_collection" }, { status: "ready", courses: [], updatedAt: null }, { status: "unavailable" }, null] as (StudentOverview | null)[]) {
    const m = live(o, nomatch), label = o?.status ?? "unread";
    assert.notEqual(m.run.phase, "complete", label);
    assert.doesNotMatch(m.run.verdict + " " + m.run.label + " " + m.run.summary, DONE_WORDS, label);
    assert.notEqual(m.mascot.pose, "done", label);
    assert.doesNotMatch(m.mascot.word, /완료/, label);
    assert.equal(m.run.round, null, label);
  }

  // what the round says about the account still holds: a school login it waits for, a failed attempt
  const auth = live(READY, withRound(round("awaiting-auth", [{ courseKey: OLD, status: "awaiting-auth", fault: "reauth_required" }])));
  assert.deepEqual([auth.run.verdict, auth.run.session.state, auth.mascot.pose, auth.run.ratio], ["로그인 확인 필요", "expired", "waiting-you", "모름"]);
  assert.deepEqual(auth.needs.map(n => n.key), ["account"]);
  const failed = live(READY, withRound(round("failed", [{ courseKey: OLD, status: "failed" }])));
  assert.deepEqual([failed.run.verdict, failed.run.phase, failed.mascot.pose, failed.mascot.word, failed.run.ratio], ["수집 실패", "failed", "oops", "수집 실패", "모름"]);
  assert.deepEqual(failed.needs.map(n => n.key), ["retry"]);
});

// Audit r2 #2 (truthfulness): with the timetable unread (overview null, the ordinary order: the connection answers first),
// unreadable (503, 403) or absent, core said '저장된 수집 기록에 이 시간표의 과목이 없어 과목별 결과는 모름' beside a round over
// every timetable course — a claim about courses it had not read, next to the panel's '수집이 완료됐어요' on the same screen.
const UNSCOPED = /이 시간표의 과목이 없/;
test("a stored round is said to cover none of the timetable only over a timetable that was read: reading → 확인 중, unreadable → 읽지 못해", () => {
  const covering = withRound(ALL_COLLECTED());
  for (const o of OVERVIEWS) for (const c of [...ROUND_SHAPES, covering]) {
    if (o?.status === "ready" && o.courses.length) continue;
    const vm = live(o, c), label = `${o?.status ?? "unread"} × ${c.collection.result?.status}`;
    assert.doesNotMatch([vm.availability.run.reason, vm.run.summary, vm.run.verdict, vm.run.label, liveReadback(vm).note].join(" "), UNSCOPED, label);
  }
  // overview not read yet: the round's success words wait for the timetable, as the mascot and the summary already do
  const reading = live(null, covering);
  assert.deepEqual([reading.run.verdict, reading.run.label, reading.run.phase, reading.run.ratio, reading.run.round], ["확인 중", "수집 결과 확인 중", "stopped", "—", null]);
  assert.match(reading.availability.run.reason, /시간표를 확인하는 중이라 과목별 결과는 아직 모름/);
  assert.equal(liveReadback(reading).note, reading.availability.run.reason);
  assert.deepEqual([reading.mascot.word, reading.run.summary], ["확인 중", "시간표를 확인하고 있어요"]);
  // what the round says about the account does not wait for the timetable
  assert.equal(live(null, withRound(round("failed", [{ courseKey: K0, status: "failed" }]))).run.verdict, "수집 실패");
  // overview 503 · 403 · disconnected: the timetable could not be read, so which courses the round covers is 모름
  for (const o of [{ status: "unavailable" }, { status: "forbidden" }, { status: "disconnected" }] as StudentOverview[]) {
    const m = live(o, covering);
    assert.match(m.availability.run.reason, /시간표를 읽지 못해 과목별 결과는 모름/, o.status);
    assert.deepEqual([m.run.verdict, m.run.ratio, m.run.round], ["결과 모름", "—", null], o.status);
  }
  assert.match(live({ status: "awaiting_collection" }, covering).availability.run.reason, /저장된 시간표가 없어 과목별 결과는 모름/);
  assert.match(live({ status: "ready", courses: [], updatedAt: null }, covering).availability.run.reason, /시간표에 과목이 없어/);
  // over a read timetable the claim stays where it is true, and the same round is this timetable's once the overview lands
  assert.match(live(READY, withRound(round("collected", [{ courseKey: OLD, status: "collected" }]))).availability.run.reason, UNSCOPED);
  const landed = live(READY, covering);
  assert.deepEqual([landed.run.verdict, landed.run.ratio], ["수집 완료", "3/3"]);
  assert.doesNotMatch(landed.availability.run.reason, UNSCOPED);
});

test("a round's success words are counted over the timetable: 일부 when it covers part of it, nothing collected is not 일부 수집", () => {
  // collected over one of three timetable courses: the other two are 결과 모름, so the timetable is not 수집 완료
  const subset = live(READY, withRound(round("collected", [{ courseKey: K0, status: "collected" }])));
  assert.deepEqual([subset.run.verdict, subset.run.phase, subset.run.ratio], ["일부 수집", "partial", "1/3"]);
  assert.deepEqual(subset.run.round, { retained: false });
  assert.match(subset.run.summary, /^일부 과목의 수집을 마쳤어요/);
  assert.notEqual(subset.mascot.pose, "done");
  assert.equal(subset.mascot.word, "부분 완료");
  assert.deepEqual(subset.courses.map(c => c.statusWord), ["수집 완료", "결과 모름", "결과 모름"]);
  // a partial round whose only collected course is outside the timetable collected nothing here
  const none = live(READY, withRound(round("partial", [{ courseKey: K0, status: "failed", fault: "source_unavailable" }, { courseKey: OLD, status: "collected" }])));
  assert.deepEqual([none.run.verdict, none.run.phase, none.run.ratio], ["일부만 진행", "partial", "0/3"]);
  assert.match(none.run.summary, /^수집이 일부만 진행됐어요/);
  assert.deepEqual([none.mascot.pose, none.mascot.word], ["oops", "수집 실패"]);
  assert.deepEqual(none.needs.map(n => n.key), ["retry"]);
});

test("invariant over every overview × connection × stored round: 완료 words, phase complete and the done mascot only for a fully collected timetable", () => {
  for (const o of OVERVIEWS) for (const c of [...CONNECTIONS, ...ROUND_SHAPES]) {
    const vm = live(o, c), r = vm.run, label = `${o?.status ?? "null"} × ${c === null || c === "unavailable" ? String(c) : `${c.collection.status}/${c.collection.result?.status ?? "-"}/${c.collection.result?.courses.map(x => x.courseKey === OLD ? "old" : x.status).join("+") ?? ""}`}`;
    const full = r.total > 0 && r.counts.collected === r.total;
    assert.equal(r.phase === "complete", full && r.round !== null && !r.round.retained && /수집 완료/.test(r.verdict), `${label}: phase ${r.phase} vs ${r.counts.collected}/${r.total}`);
    if (vm.mascot.pose === "done") assert.ok(full, `${label}: done mascot over ${r.counts.collected}/${r.total}`);
    if (/수집 완료|수집이 완료/.test(r.verdict + " " + r.label + " " + r.summary.split(" · ")[0])) assert.ok(full, `${label}: «${r.verdict} · ${r.summary}» over ${r.counts.collected}/${r.total}`);
    if (/일부 수집|마쳤|부분 완료/.test(r.verdict + " " + r.summary.split(" · ")[0] + " " + vm.mascot.word)) assert.ok(r.counts.collected > 0, `${label}: partial success over no collected timetable course`);
    if (r.round) assert.ok(r.counts.collected + r.counts["awaiting-auth"] + r.counts.failed > 0, `${label}: a measured round covers a timetable course`);
    if (UNSCOPED.test(vm.availability.run.reason + " " + r.summary))
      assert.ok(o?.status === "ready" && o.courses.length > 0 && r.round === null, `${label}: 'none of this timetable's courses' over a timetable that was not read`);
  }
});

test("DP03.3: livePhase is the one phase mapping (liveDefaultView and the onboarding gate read it), and every account need targets the gate", () => {
  const cases: [StudentOverview | null, LiveConnection, string][] = [
    [null, null, "checking"], [{ status: "sign_in_required" }, null, "signed-out"], [null, UNCONNECTED, "signed-out"], [null, "unavailable", "server-unavailable"],
    [null, view({ state: "failed", verification: { status: "rejected", reason: null } }), "rejected"],
    [null, view({ state: "needs_user_action", verification: { status: "needs_user_action", reason: null } }), "needs-user"],
    [null, view({ verification: { status: "unavailable", reason: null } }), "unverified"], [{ status: "reauth_required" }, view(), "reauth"],
    [READY, view(), "verified"],
  ];
  for (const [overview, connection, phase] of cases) {
    assert.equal(livePhase({ overview, connection }), phase);
    assert.equal(liveDefaultView({ overview, connection }), phase === "checking" ? null : "today", `${phase}: today once anything answered`);
    const vm = live(overview, connection);
    for (const n of vm.needs) {
      if (n.key === "account") {
        assert.deepEqual(n.target, { kind: "connect" }, `${phase}: ${n.id}`);
        assert.doesNotMatch(n.primary + n.meta + n.why, /설정/, `${phase}: ${n.id} words follow the gate`);
      } else assert.deepEqual(n.target, { kind: "view", view: "settings" }, `${phase}: ${n.id}`);
    }
  }
  assert.deepEqual(live(null, "unavailable").needs.map(n => [n.key, n.target.kind]), [["retry", "view"]], "an unreadable state still goes to settings");
});

test("DP03.3: LIVE_CAPABILITIES says what a verified connection shows right away and agrees with the availability flags", () => {
  assert.deepEqual(LIVE_CAPABILITIES, { timetable: true, notices: true, deadlines: true });
  const vm = live(READY, view({ collection: { status: "committed", reason: null } }), { inbox: null, courseDates: { state: "loading" } });
  assert.equal(vm.availability.courses.state === "ok", LIVE_CAPABILITIES.timetable, "timetable: the courses of a ready overview");
  assert.equal(vm.availability.inbox.state !== "unavailable", LIVE_CAPABILITIES.notices, "notices: the server reader is available, its response is still pending");
  assert.match(vm.availability.inbox.reason, /확인하고 있어요/);
  assert.equal(vm.inboxRead?.count, null, "an available reader does not invent a completed read");
  assert.equal(vm.availability.deadlines.state !== "unavailable", LIVE_CAPABILITIES.deadlines);
  // DP04.42: the candidate read is composed in production (course-notices action "dates"); candidates, not confirmed deadlines.
  assert.match(vm.availability.deadlines.reason, /날짜를 읽고 있어요/);
  assert.ok(Object.isFrozen(LIVE_CAPABILITIES), "one value to change when a server capability lands");
});

test("a stored timed round distinguishes a first inventory from measured new items", () => {
  const timed = { ...round("collected", [{ courseKey: K0, status: "collected", added: 4, changed: 1 }]),
    startedAt: "2026-11-30T03:00:00Z", finishedAt: "2026-11-30T03:01:35Z" };
  const first = live(READY, withRound(timed));
  assert.equal(first.courses[0]!.newCount, null);
  assert.match(first.courses[0]!.caption, /첫 수집/);
  const next = live(READY, withRound({ ...timed, baselineRoundId: "previous" }));
  assert.equal(next.courses[0]!.newCount, 4);
  assert.equal(next.courses[1]!.newCount, null);
  assert.match(next.run.window, /12:00.*12:01/);
  assert.match(next.run.duration, /1분 35초/);
  assert.equal(next.run.cost, "$—");
  assert.match(next.courses[0]!.caption, /변경 1개/);
  assert.ok(!next.run.unknown.some(c => c.id === K0));
  const retained = live(READY, withRound({ ...timed, baselineRoundId: "previous" }, { status: "blocked", reason: "new attempt failed" }));
  assert.equal(retained.run.stale, true);
  assert.match(retained.courses[0]!.caption, /이전 수집/);
});

test("DP04.17: with study drafts unread the live queue never says 할 일은 없어요 (the list is not complete)", () => {
  const v = withRound(round("collected", [{ courseKey: K0, status: "collected" }, { courseKey: K1, status: "collected" }, { courseKey: K2, status: "collected" }]));
  const unread = live(READY, v);
  assert.equal(unread.availability.needs.state, "empty");
  assert.doesNotMatch(unread.availability.needs.reason, /할 일은 없어요/);
  assert.match(unread.availability.needs.reason, /복습 노트 초안을 지금 확인할 수 없어요/);
  assert.match(unread.availability.needs.reason, /이 목록에 모으지 않아요/);
  const read = live(READY, v, { studyDrafts: { drafts: [], cursor: null } });
  assert.equal(read.availability.needs.state, "empty");
  assert.match(read.availability.needs.reason, /할 일은 없어요/, "a read, empty drafts page completes the account queue");
});
