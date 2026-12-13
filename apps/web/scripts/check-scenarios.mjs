// DP04.6: the end-to-end live scenarios of scripts/check.mjs that need more than one connection + overview answer —
// full (every student endpoint answers 200 with clearly-test data), rejected and needs-user (a submitted login the school
// refused or wants finished by hand, its reason verbatim), reauth (a later round that needs the school login again while
// the earlier timetable is kept), offline (the browser goes offline mid-session and comes back) and first-vs-later (the
// baseline round, then a later round with new items). Each scenario makes a fresh per-page state (make()) whose api()
// answers a request or returns undefined for the scenario's static answers, and steps that act on the page between reads.
//
// Everything here is synthetic: 테스트 과목 A–C, test-* ids, the fixed clock's September 2026, no real names. assert()
// returns { label, ok, lane? }: a row with a lane is the owner directive's TARGET behaviour that a parallel lane is
// still building — check.mjs prints a miss as `PENDING <lane>: <label>` and does not fail on it; a row without a lane is
// current behaviour, and a miss fails the run.

const TERM = "2026-2";
const key = code => `${TERM}/${code}/01`;
/** Timetable-keyed courses (packages/contracts timetable courseKeyOf), so the inbox and dates can name them. */
export const FULL_COURSES = [
  { id: key("TST1001"), name: "테스트 과목 A", schedule: "월 1-2 · 수 3-4", room: "테스트관 101" },
  { id: key("TST1002"), name: "테스트 과목 B", schedule: "화 5-6", room: null },
  { id: key("TST1003"), name: "테스트 과목 C", schedule: null, room: null },
];
const [A, B, C] = FULL_COURSES.map(c => c.id);
const TENANT = "app:test";
const ref = (artifactId, revisionId = "1") => ({ tenantId: TENANT, artifactId, revisionId });

export const LONG_TITLE = "테스트 과제: 2학기 중간 프로젝트 보고서의 제출 형식과 평가 기준, 그리고 팀 구성 변경 신청 방법에 관한 아주 긴 안내 제목 (합성 데이터)";
/** The stored originals (title + exact body) the inbox, the dates and the body reader point at. */
export const ORIGINALS = {
  "test-notice-a1": { courseKey: A, kind: "notice", title: "테스트 공지: 실습 장소 안내", modifiedAt: "2026-09-14T09:00:00+09:00",
    body: "테스트용 합성 공지입니다.\n9월 17일 실습은 테스트관 102호에서 진행합니다.\n준비물은 따로 없습니다." },
  "test-assignment-a2": { courseKey: A, kind: "assignment", title: LONG_TITLE, modifiedAt: "2026-09-14T18:30:00+09:00",
    body: "테스트용 합성 과제 원문입니다.\n중간 프로젝트 보고서는 9월 22일 22:15까지 제출합니다.\n보고서 형식은 자유이며, 제출은 학생이 직접 합니다." },
  "test-notice-b1": { courseKey: B, kind: "notice", title: "테스트 공지: 휴강? 본문을 확인하세요", modifiedAt: "2026-09-15T08:10:00+09:00",
    body: "테스트용 합성 공지입니다. 이번 주 수업은 정상 진행합니다.\n보강 일정은 다음 주 중 안내합니다." },
  // a later round's new item (first-vs-later)
  "test-notice-b2": { courseKey: B, kind: "notice", title: "테스트 공지: 다음 주 실습 자료 업로드", modifiedAt: "2026-09-15T09:50:00+09:00",
    body: "테스트용 합성 공지입니다. 다음 주 실습 자료를 올렸습니다." },
};
const candidate = (artifactId, text, extra) => {
  const body = ORIGINALS[artifactId].body, start = body.indexOf(text);
  if (start < 0) throw new Error(`date text «${text}» is not in ${artifactId}`);
  return { text, span: { start, end: start + text.length }, status: "resolved", basis: "absolute", date: null, endDate: null,
    time: null, weekday: null, reason: null, flags: [], segmentIndex: null, ...extra };
};
const DATES = {
  "test-notice-a1": [candidate("test-notice-a1", "9월 17일", { date: "2026-09-17", weekday: "목" })],
  "test-assignment-a2": [candidate("test-assignment-a2", "9월 22일 22:15", { date: "2026-09-22", time: "22:15", weekday: "화" })],
  "test-notice-b1": [candidate("test-notice-b1", "다음 주 중", { status: "unresolved", basis: "relative", reason: "날짜를 특정할 수 없어요" })],
};
const item = id => ({ artifactId: id, revisionId: "1", kind: ORIGINALS[id].kind, title: ORIGINALS[id].title,
  modifiedAt: ORIGINALS[id].modifiedAt, classification: null });
const transcript = ref("test-lecture/a/week3/transcript");
export const COMPARISONS = [
  { id: "test-cmp-matched", courseKey: A, title: "테스트 과목 A 3주차 강의", transcript, date: "2026-09-17",
    quote: "17일 실습은 102호에서 합니다.", startSeconds: 120, endSeconds: 128, status: "matched", asOf: "2026-09-15T00:40:00.000Z" },
  { id: "test-cmp-video-only", courseKey: A, title: "테스트 과목 A 3주차 강의", transcript, date: "2026-09-24",
    quote: "24일에 짧은 퀴즈를 봅니다.", startSeconds: 300, endSeconds: 306, status: "video_only_as_of", asOf: "2026-09-15T00:40:00.000Z" },
  { id: "test-cmp-pending", courseKey: A, title: "테스트 과목 A 3주차 강의", transcript, date: null,
    quote: "보강 날짜는 다음 시간에 알려 줄게요.", startSeconds: null, endSeconds: null, status: "comparison_pending", asOf: null },
];
const comparisons = { items: COMPARISONS, cursor: null, state: "ready" };
const inbox = ({ roundId = "test-round-3", sequence = 3, baseline = false, ids = ["test-notice-a1", "test-assignment-a2", "test-notice-b1"] } = {}) => ({
  roundId, sequence, baseline, cursor: null, lectureComparisons: comparisons,
  courses: FULL_COURSES.map(c => ({ courseKey: c.id, state: "known", items: ids.filter(id => ORIGINALS[id].courseKey === c.id).map(item) })),
});
const event = (eventKey, artifactId, status) => {
  const cand = DATES[artifactId][0], o = ORIGINALS[artifactId];
  return { eventKey, courseKey: o.courseKey, status, date: cand.date, time: cand.time, periodStart: null, reason: null,
    source: { artifactId, revisionId: "1" }, candidate: cand };
};
export const CALENDAR = { events: [event("test-event-1", "test-notice-a1", "confirmed"), event("test-event-2", "test-assignment-a2", "proposed")],
  pending: false, cursor: null, lectureComparisons: comparisons };
const draftRow = published => ({ draft: { artifactId: "test-study/draft-1", revisionId: "1" }, title: "테스트 과목 A 3주차 복습 초안",
  overview: "테스트용 합성 복습 초안입니다. 저장된 공지와 전사에서만 만들었어요.", courseKey: A, weekKey: "2026-W38", state: "draft",
  observedAt: "2026-09-15T00:50:00.000Z", publication: published ? { artifactId: "test-study/published-1", revisionId: "1" } : null,
  units: [{ unitId: "test-unit-1", header: "실습 장소와 준비", summary: "실습은 테스트관 102호에서 진행해요.",
    selfTest: [{ question: "이번 실습 장소는?", answer: "테스트관 102호" }], checkpoints: [{ text: "실습 장소를 다시 확인하기" }] }],
  violations: [] });
// BK04.1 (decisions/rows/20261214-0510-9c54f656-bk04-1-effective-cap.tsv): the report always states the enforced cap
// with capSource and capReached; a US$2 cap is a writer's explicit one. Kept parseable by tests/check-scenario-fixtures.test.ts.
export const USAGE = { day: "2026-09-15", metered: true, spentUSD: 0.42, heldUSD: 0.05, capUSD: 2, capSource: "explicit", capReached: false,
  byRoute: { generation: 0.3, embedding: 0.12 } };
const lecture = { title: "테스트 과목 A 3주차 강의", sourceRef: ref("test-lecture/a/week3/source"), bundleRef: ref("test-lecture/a/week3/bundle"),
  transcriptRef: transcript, status: "complete", gaps: [], highlights: [], highlightStatus: "unavailable",
  segments: [{ index: 0, startSeconds: 0, endSeconds: 30, text: "테스트용 합성 전사입니다. 17일 실습은 102호에서 합니다.", transcriptRef: transcript }],
  noticeComparison: { status: "ready", entries: COMPARISONS.map(({ courseKey, title, transcript: _t, ...entry }) => entry) } };

/** Answers every student endpoint the full scenario's page reads; `round` picks the inbox, `published` the draft state. */
function fullApi(state) {
  return (method, path, body, query) => {
    if (path === "/api/student/inbox") return [200, state.inbox()];
    if (path === "/api/student/usage") return [200, USAGE];
    if (path === "/api/student/tasks") return [200, { generationReady: true, tasks: [{ taskId: "test-task-1", completed: 1, total: 3 }] }];
    if (path === "/api/student/calendar") return [200, CALENDAR];
    if (path === "/api/student/attendance-reminders") return [200, { setting: { windows: [], updatedAt: null }, receipts: [] }];
    if (path === "/api/student/feedback") return [200, { binding: "00000000-0000-4000-8000-000000000001", generation: 1, enabled: false, canCollect: true }];
    if (path === "/api/student/study-drafts") {
      if (body?.action === "confirm") { state.published = true; return [200, { publication: { artifactId: "test-study/published-1", revisionId: "1" } }]; }
      return [200, { drafts: [draftRow(state.published)], cursor: null }];
    }
    if (path === "/api/student/course-notices") {
      if (body?.action === "dates") return [200, { cursor: null, sources: Object.entries(DATES).filter(([id]) => ORIGINALS[id].courseKey === body.courseKey)
        .map(([id, dates]) => ({ artifactId: id, revisionId: "1", title: ORIGINALS[id].title, kind: ORIGINALS[id].kind, dates })) }];
      const o = ORIGINALS[body?.artifactId];
      if ((body?.action === "read" || body?.action === "date-source") && o && o.courseKey === body.courseKey) return [200, { title: o.title, body: o.body }];
      return [404, { status: "not_found" }];
    }
    if (path === "/api/student/lectures") return [200, query.get("courseId") === A ? { status: "ready", lectures: [lecture], cursor: null }
      : { status: "empty", lectures: [], cursor: null }];
    return undefined;
  };
}

// ---------- connection views (the gateway's StudentConnectionView, workers/gateway student-connection.ts) ----------
const verified = patch => ({ state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null },
  collection: { status: "committed", reason: null }, updatedAt: "2026-09-15T00:40:00.000Z", ...patch });
const round = (roundId, sequence, status, courses) => ({ roundId, sequence, status,
  snapshotRef: { tenantId: TENANT, artifactId: `test/collection/${roundId}`, revisionId: "1" }, courses });
const collectedRound = (roundId, sequence) => round(roundId, sequence, "collected", FULL_COURSES.map(c => ({ courseKey: c.id, status: "collected" })));
const UNCONNECTED = { state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: null };
/** Verbatim reasons a school could send back (synthetic wording, never a real school's page). */
export const REJECTED_REASON = "테스트 학교 응답: 아이디 또는 비밀번호가 올바르지 않습니다. (합성 사유)";
export const NEEDS_USER_REASON = "테스트 학교 응답: 비밀번호 변경 기간입니다. 학교 포털에서 직접 로그인을 마쳐 주세요. (합성 사유)";
const submitted = (state, status, reason) => ({ state, loginId: "test-student", credential: "absent", verification: { status, reason },
  collection: { status: "not_started", reason: null }, updatedAt: "2026-09-15T01:16:00.000Z" });

const ready = [200, { status: "ready", courses: FULL_COURSES, updatedAt: "2026-09-15T00:40:00.000Z" }];
/** Submits the connection form of the one account panel on 설정 with the synthetic login (never a real credential). */
async function submitLogin(page) {
  await page.evaluate(() => { location.hash = "#settings"; });
  const panel = page.locator("#live-connection");
  await panel.getByRole("button", { name: "계정 연결", exact: true }).click({ timeout: 5000 });
  await panel.getByLabel("LMS 아이디").fill("test-student");
  await panel.getByLabel("비밀번호").fill("test-password-not-real");
  await panel.getByRole("button", { name: "연결하기", exact: true }).click();
  await page.waitForTimeout(900);
}

/** Visible text that would claim something the scenario does not have. */
const has = (texts, re) => texts.some(t => re.test(t));
const CONNECTED_CLAIM = /연결되어 있어요|연결됨|LMS 세션 (?:정상|유효|연결)/;
const DEADLINE_CLAIM = /D-\d|마감\s*\d|\d+\/\d+\s*마감/;

export const SCENARIOS = {
  full: { defaultHash: "", only: "c",
    connection: [200, verified({ collection: { status: "committed", reason: null, result: collectedRound("test-round-3", 3) } })],
    overview: ready, other: [503, { status: "unavailable" }],
    make() { const state = { published: false, inbox: () => inbox() }; return { api: fullApi(state) }; },
    assert({ view, text, phase, width }) {
      const out = [];
      if (view === "today") {
        out.push({ label: "full today: the long Korean assignment title is on screen", ok: text.some(t => t.includes(LONG_TITLE)) });
        out.push({ label: "full today: the inbox names a later round's count (새 소식 3건)", ok: has(text, /새 소식 3건/) });
        out.push({ label: "full today: lecture comparisons are summarised (영상 날짜 비교)", ok: has(text, /영상 날짜 비교/) });
        out.push({ label: "full today: the 마감 LCD cell does not say 연결 전 once the calendar answered", ok: !has(text, /^마감 · 연결 전$/) });
        out.push({ label: "full today: date candidates are listed in the rail (9월 17일)", ok: has(text, /9월 17일|9\/17/) });
        out.push({ label: "full today: the summary does not say 공지·과제 were not read once the inbox answered", ok: !has(text, /공지·과제는 아직 읽어 오지 못해/) });
        out.push({ label: "full today: course chips do not say 새 항목 모름 for courses the inbox read (state known)", ok: !has(text, /^새 항목 모름$/), lane: "DP04.5" });
      }
      if (view === "courses") out.push({ label: "full courses: no course says 다음 마감 연결 전 once dates answered", ok: !(text.includes("다음 마감") && text.includes("연결 전")) });
      if (view === "calendar") {
        out.push({ label: "full calendar: the confirmed event's day is shown (17)", ok: has(text, /17/) });
        out.push({ label: "full calendar: a month view exists (월 toggle or month grid)", ok: has(text, /^월$|월간|한 달/) });
        out.push({ label: "full calendar: the plan does not say 연결 전 once the calendar answered", ok: !has(text, /^연결 전$/) });
      }
      if (view === "settings") out.push({ label: "full settings: today's usage is shown (US$0.42)", ok: has(text, /US\$0\.42/) });
      out.push({ label: `full ${view}: no raw ISO timestamp reaches the screen (2026-09-14T09:00…)`, ok: !has(text, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/), lane: "DP04.5" });
      if (view === "notes" || view === "today") out.push({ label: `full ${view}: the study draft title is reachable`, ok: has(text, /3주차 복습 초안/), lane: view === "today" ? "DP04.1" : undefined });
      void phase; void width;
      return out;
    } },
  rejected: { defaultHash: "", only: "c",
    connection: [200, UNCONNECTED], overview: [401, { status: "sign_in_required" }], other: [401, { status: "sign_in_required" }],
    make() { return { api: (method, path) => path === "/api/student/connect" && method === "POST" ? [200, submitted("failed", "rejected", REJECTED_REASON)] : undefined }; },
    steps: [{ name: "submitted", act: submitLogin }],
    assert({ view, text, all, phase }) {
      if (phase !== "submitted") return [];
      return [{ label: "rejected: the school's reason is shown verbatim", ok: all.some(t => t.includes(REJECTED_REASON)) },
        { label: "rejected: nothing claims a connected account", ok: !has(text, CONNECTED_CLAIM) },
        { label: `rejected ${view}: nothing claims a deadline`, ok: !has(text, DEADLINE_CLAIM) }];
    } },
  "needs-user": { defaultHash: "", only: "c",
    connection: [200, UNCONNECTED], overview: [401, { status: "sign_in_required" }], other: [401, { status: "sign_in_required" }],
    make() { return { api: (method, path) => path === "/api/student/connect" && method === "POST" ? [200, submitted("needs_user_action", "needs_user_action", NEEDS_USER_REASON)] : undefined }; },
    steps: [{ name: "submitted", act: submitLogin }],
    assert({ text, all, phase }) {
      if (phase !== "submitted") return [];
      return [{ label: "needs-user: the school's reason is shown verbatim", ok: all.some(t => t.includes(NEEDS_USER_REASON)) },
        { label: "needs-user: the headline asks the student to finish the school login", ok: has(all, /학교 로그인을 직접 마쳐 주세요/) },
        { label: "needs-user: nothing claims a connected account", ok: !has(text, CONNECTED_CLAIM) }];
    } },
  reauth: { defaultHash: "", only: "c",
    connection: [200, verified({ collection: { status: "blocked", reason: null, fault: "reauth_required", result: collectedRound("test-round-2", 2) } })],
    overview: ready, other: [503, { status: "unavailable" }],
    make() { return { api: (method, path) => path === "/api/student/usage" ? [200, USAGE] : undefined }; },
    assert({ view, text, all }) {
      const out = [];
      if (view === "today") {
        out.push({ label: "reauth today: the timetable is kept (테스트 과목 A–C on screen)", ok: ["테스트 과목 A", "테스트 과목 B", "테스트 과목 C"].every(n => has(text, new RegExp(n))) });
        out.push({ label: "reauth today: a school-login need is raised (로그인 확인)", ok: has(text, /로그인 (?:다시 )?확인|다시 인증/) });
      }
      if (view === "settings") out.push({ label: "reauth settings: the account panel offers 로그인 다시 확인", ok: has(all, /로그인 다시 확인/) });
      out.push({ label: `reauth ${view}: no '연결 전' for the school account while the session answered`, ok: !has(text, /LMS 세션 연결 전|계정 연결 전/) });
      return out;
    } },
  offline: { defaultHash: "", only: "c",
    connection: [200, verified({ collection: { status: "committed", reason: null, result: collectedRound("test-round-3", 3) } })],
    overview: ready, other: [503, { status: "unavailable" }],
    make() { const state = { published: false, inbox: () => inbox() }; return { api: fullApi(state) }; },
    steps: [
      { name: "offline", act: async (page, run) => { run.offline = true; await page.context().setOffline(true); await page.evaluate(() => { location.hash = "#calendar"; }); await page.waitForTimeout(400); await page.evaluate(() => { location.hash = "#today"; }); } },
      // the page re-reads after its own reconnect settle (DP04.5 RECONNECT_SETTLE_MS): wait for that request, not a sleep
      { name: "online", awaits: "request", act: async (page, run) => { run.offline = false; await page.context().setOffline(false); } },
    ],
    assert({ view, text, phase, calls }) {
      if (view !== "today") return [];
      if (phase === "offline") return [
        { label: "offline: the page says it is offline (오프라인 / 인터넷 연결)", ok: has(text, /오프라인|인터넷 연결/) },
        { label: "offline: the already-read inbox stays on screen", ok: text.some(t => t.includes(LONG_TITLE)) }];
      if (phase === "online") return [
        { label: "online: the offline notice is gone after the browser is back online", ok: !has(text, /오프라인|인터넷 연결이 끊/) },
        { label: "online: the inbox is still on screen", ok: text.some(t => t.includes(LONG_TITLE)) },
        { label: "online: coming back online re-reads the student state (a request after the online event)", ok: calls.length > 0 }];
      return [];
    } },
  "first-vs-later": { defaultHash: "", only: "c",
    connection: [200, verified({ collection: { status: "committed", reason: null, result: collectedRound("test-round-1", 1) } })],
    overview: ready, other: [503, { status: "unavailable" }],
    make() {
      const state = { published: false, later: false };
      state.inbox = () => state.later ? inbox({ roundId: "test-round-2", sequence: 2, baseline: false, ids: ["test-notice-b2"] })
        : inbox({ roundId: "test-round-1", sequence: 1, baseline: true });
      const api = fullApi(state);
      return { api: (method, path, body, query) => path === "/api/student/connection" && state.later
        ? [200, verified({ collection: { status: "committed", reason: null, result: collectedRound("test-round-2", 2) } })] : api(method, path, body, query),
      step: () => { state.later = true; } };
    },
    steps: [{ name: "later", act: async (page, run) => { run.step(); await page.reload({ waitUntil: "load" }); }, reload: true }],
    assert({ view, text, phase }) {
      if (view !== "today") return [];
      if (phase === "") return [
        { label: "first round: the inbox says 첫 수집 with its count", ok: has(text, /첫 수집 · 3건/) },
        { label: "first round: nothing claims new items against an earlier round (새 소식)", ok: !has(text, /새 소식 \d/) }];
      return [
        { label: "later round: the inbox counts the new item (새 소식 1건)", ok: has(text, /새 소식 1건/) },
        { label: "later round: the new item's title is on screen", ok: has(text, /다음 주 실습 자료 업로드/) },
        { label: "later round: the first round's 첫 수집 wording is gone", ok: !has(text, /첫 수집 · /) }];
    } },
};
/** Every string the new scenarios render on purpose: none may contain a preview fixture marker. */
export const SCENARIO_TEXT = [...FULL_COURSES.flatMap(c => [c.id, c.name, c.room ?? ""]), ...Object.values(ORIGINALS).flatMap(o => [o.title, o.body]),
  ...COMPARISONS.flatMap(c => [c.title, c.quote]), REJECTED_REASON, NEEDS_USER_REASON];
