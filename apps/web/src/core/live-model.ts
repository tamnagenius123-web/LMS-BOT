// Pure live view-model builder (DP03.2): the normal URL's ViewModel comes only from the student's real sources —
// GET /api/student/overview (course name, weekday schedule text, room; read once per load by student-live and handed
// over through its onOverview hook) and GET /api/student/connection (connection, verification and collection status)
// — plus the student's own local edits (board, notes, materials, marks, prefs, passed suggestions).
//
// Truthfulness (LIVE-01B, BA10 wording, AGENTS.md domain invariants): nothing here reads the synthetic fixtures.
// Every area without a real source is flagged in `availability` with a Korean reason naming what is missing, and its
// lists are empty. Waiting or uncertain never renders as done: no course is 'collected', newCount is null (모름),
// the run is never 'complete', and no clock time is invented for a class (contracts/timetable.ts: period wording only).
//
// Mapping (one place, so options never derive it themselves):
//   phase   from the connection view (and the overview's 401):  checking · signed-out · rejected · needs-user · reauth ·
//           unverified · server-unavailable · verified
//   courses overview.ready → status 'queued' with statusWord/caption from the collection status (공지 수집 전 · 수집 막힘 ·
//           결과 모름), stages all 'none', meetings parsed from the schedule text, next = today's or the next meeting
//   run     collection.status → verdict/label; phase 'failed' only for blocked, else 'stopped'; stale (새 항목 모름);
//           no id, window, duration, cost or budget
//   session checking · expired (signed out, rejected, needs the student, reauth) · unknown (+ the server's reason) ·
//           valid only for a verified account with a ready overview
//   needs   at most one, always to the settings view: connect, reconnect, finish the school login, start collecting,
//           collection blocked (reason verbatim), connection unreadable
//   mascot  waiting-you when the student must act · reading while checking · oops when a server cannot answer or
//           collection is blocked · idle-wave when connected and ready
import { AREAS, materialViews, SESSION_WORD } from "./model.js";
import type {
  AllDayFixture, AppState, Area, Availability, BoardView, CourseMeeting, CourseStatus, CourseView, LiveConnection, LiveSnapshot,
  MascotArt, MascotPose, MaterialAnalysis, NeedView, NotePageView, RunView, SessionState, StudentConnectionView, StudentOverview,
  StudyView, Swatch, ViewModel,
} from "./types.js";

export { AREAS };

export interface LiveModelInput {
  /** null: not read yet, or cleared by an account change. */
  overview: StudentOverview | null;
  connection: LiveConnection;
  now: Date;
  /** Local state; only the student's own slices are read (board, notes, materials, marks, published, unsaved, prefs, passed, turns). */
  state: AppState;
  analyses: Map<string, MaterialAnalysis>;
  art?: MascotArt;
}

type Phase = "checking" | "signed-out" | "rejected" | "needs-user" | "reauth" | "unverified" | "server-unavailable" | "verified";

function phaseOf(o: StudentOverview | null, c: LiveConnection): Phase {
  // The overview's 401 is the gateway saying there is no student session at all.
  if (o?.status === "sign_in_required") return "signed-out";
  if (c === null) return "checking";
  if (c === "unavailable") return "server-unavailable";
  if (c.state === "unconnected") return "signed-out";
  if (c.state === "failed" || c.verification.status === "rejected") return "rejected";
  if (c.state === "needs_user_action" || c.verification.status === "needs_user_action") return "needs-user";
  if (c.verification.status !== "verified") return "unverified";
  return o?.status === "reauth_required" ? "reauth" : "verified";
}

/** The live default route for an empty hash: settings while the student is not connected, today once anything else
 *  is known, null while nothing has answered yet. */
export function liveDefaultView({ overview, connection }: LiveSnapshot): "settings" | "today" | null {
  const p = phaseOf(overview, connection);
  return p === "signed-out" ? "settings" : p === "checking" ? null : "today";
}

// ---------- time (KST) ----------
const WEEK = ["월", "화", "수", "목", "금", "토", "일"] as const;
const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
function kst(at: Date) {
  const t = new Date(at.getTime() + 9 * 3_600_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), day: (t.getUTCDay() + 6) % 7, hh: t.getUTCHours(), mi: t.getUTCMinutes() };
}

// ---------- timetable text ----------
const DAY_OF: Record<string, number> = { 월: 0, 화: 1, 수: 2, 목: 3, 금: 4, 토: 5, 일: 6 };
/** "월 3-4 · 수 5-6" (the collector's projection: weekday + the source's period wording, joined by " · ") → meetings.
 *  Anything that does not start with a weekday is dropped rather than guessed. */
export function parseMeetings(schedule: string | null): CourseMeeting[] {
  if (!schedule) return [];
  const out: CourseMeeting[] = [];
  for (const part of schedule.split(" · ")) {
    const m = /^([월화수목금토일])\s+(\S.*)$/u.exec(part.trim());
    if (m) out.push({ day: DAY_OF[m[1]!]!, dow: m[1]!, period: m[2]!.trim() });
  }
  return out;
}
function nextMeeting(meetings: CourseMeeting[], today: number): string {
  if (!meetings.length) return "";
  const next = [...meetings].sort((a, b) => ((a.day - today + 7) % 7) - ((b.day - today + 7) % 7))[0]!;
  return next.day === today ? `오늘 ${next.period}` : `${next.dow} ${next.period}`;
}

const SWATCHES: readonly Swatch[] = ["sky", "lilac", "peach", "mint", "lemon", "rose"];
type Collection = StudentConnectionView["collection"];
const COURSE_WORD: Record<Collection["status"], { word: string; caption: string }> = {
  not_started: { word: "공지 수집 전", caption: "공지 수집 전 · 새 항목 모름" },
  blocked: { word: "수집 막힘", caption: "수집이 막혔어요 · 새 항목 모름" },
  committed: { word: "결과 모름", caption: "수집 결과를 아직 읽을 수 없어요 · 새 항목 모름" },
};

function courseViews(o: StudentOverview | null, collection: Collection | null, today: number): CourseView[] {
  if (o?.status !== "ready") return [];
  const words = collection ? COURSE_WORD[collection.status] : { word: "모름", caption: "수집 상태 모름 · 새 항목 모름" };
  return o.courses.map((c, i) => {
    const meetings = parseMeetings(c.schedule);
    // 'queued' is the one existing status that is neither done nor running; statusWord and caption carry the truth.
    return {
      id: c.id, name: c.name, swatch: SWATCHES[i % SWATCHES.length]!, glyph: [...c.name.trim()][0] ?? "·",
      schedule: c.schedule ?? "", room: c.room ?? "", status: "queued", statusWord: words.word, tone: "queue",
      newCount: null, stages: ["none", "none", "none", "none"], caption: words.caption, collectedAt: "", resumedAt: null,
      next: nextMeeting(meetings, today), due: "", cost: "$—", meetings,
    };
  });
}

// ---------- availability ----------
const A = (state: Availability["state"], reason = ""): Availability => ({ state, reason });
const MISSING = {
  inbox: "공지·과제 본문을 읽어 오는 서버 기능이 아직 연결 전이에요 · 새 항목은 0이 아니라 모름",
  deadlines: "마감을 읽어 오는 서버 기능이 아직 연결 전이에요",
  study: "복습 노트 초안을 만드는 서버 기능이 아직 연결 전이에요",
  usage: "사용량과 비용 기록이 아직 연결 전이에요",
  agent: "에이전트 제안과 하위 작업이 아직 연결 전이에요",
  classes: "교시 시각이 아직 없어요 · 시간표의 요일과 교시만 알아요",
  calendar: "요일과 교시만 보여요 · 수업 시각과 마감은 아직 연결 전이에요",
  notes: "새 노트 만들기는 아직 연결 전이에요 · 과목별 강의 노트는 설정에서 써요",
  board: "보드가 비어 있어요 · 직접 붙인 카드와 메모만 이 브라우저에 저장돼요",
  run: "수집 시각·비용·과목별 결과는 아직 연결 전이에요",
} as const;

function coursesAvailability(o: StudentOverview | null, phase: Phase): Availability {
  if (o === null) return phase === "signed-out" ? A("unavailable", "학생 계정을 연결하기 전이에요 · 연결 전에는 시간표를 표시하지 않아요") : A("loading", "시간표를 확인하고 있어요");
  switch (o.status) {
    case "ready": return o.courses.length ? A("ok") : A("empty", "아직 수집된 시간표가 없어요");
    case "disconnected": return A("empty", "아직 수집된 시간표가 없어요 · 학교 시간표가 연결되면 보여요");
    case "awaiting_collection": return A("empty", "아직 저장된 시간표가 없어요 · 설정에서 수집을 시작하거나 다시 시도해 주세요");
    case "sign_in_required": return A("unavailable", "학생 계정 연결이 필요해요 · 연결 전에는 시간표를 표시하지 않아요");
    case "reauth_required": return A("unavailable", "LMS 연결이 만료됐어요 · 다시 인증한 뒤 볼 수 있어요");
    case "forbidden": return A("unavailable", "학교 로그인이 확인되기 전이라 시간표를 볼 수 없어요");
    case "unavailable": return A("unavailable", "시간표 서비스가 응답하지 않아요 · 미리보기 데이터로 대신 표시하지 않아요");
  }
}

// ---------- needs (at most one, always to settings) ----------
const SETTINGS = { kind: "view", view: "settings" } as const;
function need(id: string, key: "account" | "retry", chip: string, title: string, why: string, consequence: string, primary: string): NeedView {
  return { id, key, chip, title, meta: "설정 · 학생 계정", why, consequence, primary, target: SETTINGS, courseIds: [], rank: 1, wait: null };
}
function needsFor(phase: Phase, c: LiveConnection): NeedView[] {
  const view = typeof c === "object" && c !== null ? c : null;
  const reason = view?.verification.reason ?? null;
  switch (phase) {
    case "checking": return [];
    case "signed-out": return [need("need-account-connect", "account", "계정 연결", "학생 계정을 연결해 주세요",
      "연결하기 전에는 시간표와 수집 상태를 읽을 수 없어요", "연결 전에는 실제 정보를 하나도 표시하지 않아요", "계정 연결하러 가기")];
    case "rejected": return [need("need-account-rejected", "account", "다시 연결", "학교 로그인이 거부됐어요 · 다시 연결해 주세요",
      reason ?? "거부 사유가 전달되지 않았어요", "다시 연결하기 전에는 아무것도 읽지 않아요", "다시 연결하러 가기")];
    case "needs-user": return [need("need-account-action", "account", "학교 로그인", "학교 로그인을 직접 마쳐 주세요",
      reason ?? "학교 로그인 페이지에서 추가 확인이 필요해요", "로그인을 마치기 전에는 시간표와 공지를 읽지 않아요", "설정에서 확인하기")];
    case "reauth": return [need("need-account-reauth", "account", "다시 인증", "LMS 연결이 만료됐어요 · 다시 인증해 주세요",
      "학교 계정에서 다시 인증해야 시간표를 읽을 수 있어요", "다시 인증하기 전에는 시간표를 표시하지 않아요", "다시 연결하러 가기")];
    case "unverified": return [need("need-account-verify", "account", "로그인 확인", "학교 로그인을 아직 확인하지 못했어요",
      "로그인 정보는 저장됐지만 지금은 학교 로그인을 확인할 수 없어요 · 설정에서 다시 확인할 수 있어요",
      "확인되기 전에는 시간표와 공지를 읽지 않아요", "설정에서 다시 확인")];
    case "server-unavailable": return [need("need-account-unreadable", "retry", "상태 모름", "연결 상태를 확인하지 못했어요",
      "서버가 응답하지 않아 학생 계정 상태를 모르는 채로 두었어요", "확인되기 전에는 실제 정보를 추측해서 보여주지 않아요", "설정에서 다시 확인")];
    case "verified": {
      const col = view!.collection;
      if (col.status === "not_started") return [need("need-account-collect", "account", "수집 시작", "수집을 시작해 주세요",
        "학교 로그인은 확인됐어요 · 아직 수집을 요청하지 않았어요", "수집 전에는 공지·과제를 읽지 않아요", "설정에서 수집 시작")];
      if (col.status === "blocked") return [need("need-account-blocked", "retry", "수집 막힘", "수집이 막혔어요",
        col.reason ?? "사유가 전달되지 않았어요", "막힌 동안 새 공지·과제는 모름으로 남아요", "설정에서 다시 시도")];
      return [];
    }
  }
}

function sessionFor(phase: Phase, o: StudentOverview | null, c: LiveConnection): { state: SessionState; reason: string | null } {
  const reason = typeof c === "object" && c !== null ? c.verification.reason : null;
  switch (phase) {
    case "checking": return { state: "checking", reason: null };
    case "signed-out": case "reauth": return { state: "expired", reason: null };
    case "rejected": case "needs-user": return { state: "expired", reason };
    case "unverified": return { state: "unknown", reason };
    case "server-unavailable": return { state: "unknown", reason: null };
    case "verified": return o === null ? { state: "checking", reason: null } : { state: o.status === "ready" ? "valid" : "unknown", reason: null };
  }
}

function mascotFor(phase: Phase, o: StudentOverview | null, c: LiveConnection): { pose: MascotPose; word: string } {
  const waiting = { pose: "waiting-you", word: "나를 기다림" } as const;
  switch (phase) {
    case "signed-out": case "rejected": case "needs-user": case "reauth": return waiting;
    case "checking": return { pose: "reading", word: "확인 중" };
    case "server-unavailable": return { pose: "oops", word: "서버 응답 없음" };
    case "unverified": return { pose: "oops", word: "로그인 확인 불가" };
    case "verified": {
      if (o === null) return { pose: "reading", word: "확인 중" };
      if (o.status === "unavailable") return { pose: "oops", word: "서버 응답 없음" };
      if (o.status === "forbidden") return { pose: "oops", word: "조회 불가" };
      const col = (c as StudentConnectionView).collection.status;
      if (col === "blocked") return { pose: "oops", word: "수집 막힘" };
      if (col === "not_started") return waiting;
      return { pose: "idle-wave", word: o.status === "ready" && o.courses.length ? "연결됨" : "시간표 없음" };
    }
  }
}

const VERDICT: Record<Exclude<Phase, "verified">, string> = {
  checking: "확인 중", "signed-out": "연결 전", rejected: "로그인 필요", "needs-user": "로그인 필요", reauth: "로그인 필요",
  unverified: "확인 대기", "server-unavailable": "모름",
};
const RUN_WORD: Record<Collection["status"], { verdict: string; label: string }> = {
  not_started: { verdict: "수집 전", label: "수집 전" },
  blocked: { verdict: "수집 막힘", label: "수집 막힘" },
  committed: { verdict: "요청됨 · 결과 모름", label: "수집 요청됨" },
};
function summaryFor(phase: Phase, o: StudentOverview | null, total: number): string {
  switch (phase) {
    case "checking": return "학생 계정 상태를 확인하고 있어요";
    case "signed-out": return "학생 계정을 연결하기 전이라 보여 줄 실제 정보가 없어요";
    case "rejected": return "학교 로그인이 거부돼 아무것도 읽지 않았어요";
    case "needs-user": case "reauth": return "학교 로그인을 마쳐야 시간표와 공지를 읽을 수 있어요";
    case "unverified": return "학교 로그인을 확인하지 못해 시간표와 공지를 읽지 않았어요 · 새 항목은 0이 아니라 모름";
    case "server-unavailable": return "연결 상태를 확인하지 못했어요 · 새 항목은 0이 아니라 모름";
    case "verified":
      if (o === null) return "시간표를 확인하고 있어요";
      return total ? `시간표 ${total}과목 · 공지·과제는 아직 읽어 오지 못해 새 항목은 모름` : "아직 수집된 시간표가 없어요 · 새 항목은 모름";
  }
}

export function buildLiveViewModel(input: LiveModelInput): ViewModel {
  const { overview: o, connection: c, now, state: s } = input;
  const phase = phaseOf(o, c);
  const view = typeof c === "object" && c !== null ? c : null;
  const collection = phase === "verified" ? view!.collection : null;

  // clock, week and plan days from the browser clock in KST (the term week is known only server-side)
  const t = kst(now), time = `${pad(t.hh)}:${pad(t.mi)}`;
  const at = (k: number) => kst(new Date(now.getTime() + (k - t.day) * DAY_MS));
  const week = Array.from({ length: 7 }, (_, i) => at(i)), plan = Array.from({ length: 12 }, (_, i) => at(i));

  const courses = courseViews(o, collection, t.day);
  const total = courses.length;
  const counts = Object.fromEntries(["collected", "awaiting-auth", "verifying", "collecting", "failed", "queued", "awaiting-budget"].map(k => [k, 0])) as Record<CourseStatus, number>;
  counts.queued = total;
  const needs = needsFor(phase, c);
  const session = sessionFor(phase, o, c);
  const coursesAv = coursesAvailability(o, phase);
  const loading = phase === "checking" || (o === null && phase !== "signed-out");
  const word = phase === "verified" ? null : VERDICT[phase];
  const words = collection ? RUN_WORD[collection.status] : { verdict: word ?? "모름", label: word ?? "모름" };

  const run: RunView = {
    id: "", label: words.label, window: "—", duration: "—", cost: "$—", budget: "—",
    task: "시간표는 학생 계정에서 읽어요 · 공지·과제·마감은 수집 결과를 읽는 기능이 연결되면 보여요",
    phase: collection?.status === "blocked" ? "failed" : "stopped", verdict: words.verdict,
    // No per-course result is ever read, so the collected count is 모름 (never a measured 0/n); `collected` stays 0 only
    // because the field is a number — options draw `ratio`.
    counts, collected: 0, total, ratio: total ? "모름" : "—",
    stale: true, staleAt: null, unknown: courses, summary: summaryFor(phase, o, total),
    handoff: { phase: "none", scope: "course", courseIds: [], since: "", wait: "", expires: "", consequence: "", trail: "", steps: [] },
    session: { state: session.state, word: SESSION_WORD[session.state], reason: session.reason },
  };

  const allDay: AllDayFixture[] = courses
    .flatMap((course, ci) => course.meetings.map((m, mi) => ({ ci, mi, course, m })))
    .sort((a, b) => a.m.day - b.m.day || a.ci - b.ci || a.mi - b.mi)
    .map(({ course, m, mi }) => ({ id: `class-${course.id}-${mi}`, day: m.day, text: `${course.name} ${m.period}`, courseId: course.id,
      kind: "class", note: "시간표 · 요일과 교시만 알아요", sourceId: null }));

  const board: BoardView = {
    id: s.board.id, title: s.board.title, subtitle: s.board.subtitle,
    frames: s.board.frames.map(fr => ({ ...fr, pending: null })),
    items: s.board.items.map(it => ({ ...it, pending: null, movedFrom: null })),
    arrows: s.board.arrows.map(a => ({ ...a, pending: null })),
    tray: [],
  };
  const hasBoard = board.items.length + board.frames.length + board.arrows.length > 0;

  // The student's own notes (none until notes.create lands); a note whose course is not in this timetable is left out.
  const byId = new Map(courses.map(x => [x.id, x]));
  const pages: Record<string, NotePageView> = {};
  for (const n of Object.values(s.notes)) {
    const course = byId.get(n.courseId);
    if (course) pages[n.id] = { ...n, blocks: n.blocks.map(b => ({ ...b, pending: null })), course, sourceCount: 0 };
  }
  const tree = courses.filter(x => Object.values(pages).some(p => p.courseId === x.id)).map(x => ({ course: x, open: true,
    notes: Object.values(pages).filter(p => p.courseId === x.id).map(p => ({ id: p.id, title: p.title, kind: p.kind, progress: null })) }));
  const firstPage = Object.keys(pages)[0] ?? "";

  const study: StudyView = { noteId: "", draftHash: "", drafted: "", units: [], questions: [], integrity: "", initialRead: [],
    read: [], checked: [], confirmed: false, percent: 0, label: "—", state: "none" };

  const turns = [...s.turns].reverse();
  const availability: Record<Area, Availability> = {
    inbox: A("unavailable", MISSING.inbox),
    needs: phase === "checking" ? A("loading", "학생 계정 상태를 확인하고 있어요") : needs.length ? A("ok") : A("empty", ""),
    run: phase === "checking" ? A("loading", "수집 상태를 확인하고 있어요")
      : phase === "server-unavailable" ? A("unavailable", "수집 상태를 확인하지 못했어요")
      : phase === "signed-out" ? A("unavailable", "학생 계정을 연결하기 전이에요") : A("ok", MISSING.run),
    courses: coursesAv,
    classes: coursesAv.state === "ok" ? A("unavailable", MISSING.classes) : coursesAv,
    deadlines: A("unavailable", MISSING.deadlines),
    calendar: coursesAv.state === "ok" ? A("ok", MISSING.calendar) : coursesAv,
    board: hasBoard ? A("ok") : A("empty", MISSING.board),
    notes: firstPage ? A("ok") : A("unavailable", MISSING.notes),
    study: A("unavailable", MISSING.study),
    usage: A("unavailable", MISSING.usage),
    agent: A("unavailable", MISSING.agent),
  };
  const mascot = mascotFor(phase, o, c);

  return {
    source: "live",
    availability,
    review: "live",
    demoLabel: phase === "signed-out" ? "실제 데이터 · 계정 연결 전" : phase === "checking" ? "실제 데이터 · 확인 중" : "실제 데이터 · 내 학생 계정",
    loading,
    clock: { iso: `${t.y}-${pad(t.m)}-${pad(t.d)}T${time}:00+09:00`, dateLabel: `${t.m}월 ${t.d}일 ${WEEK[t.day]}`, weekLabel: "이번 주", time,
      stamp: `${t.m}/${t.d}(${WEEK[t.day]}) ${time} KST`, dayIndex: t.day },
    run, courses, needs, inbox: [], inboxTotal: 0, classes: [], deadlines: [], todos: [],
    plan: { days: plan.map(d => String(d.d)), dows: plan.map(d => WEEK[d.day]!), todayIndex: t.day,
      range: `${plan[0]!.m}/${plan[0]!.d} – ${plan[11]!.m}/${plan[11]!.d}`, rows: [], agentCount: 0 },
    week: { label: `${week[0]!.m}월 ${week[0]!.d}일 – ${week[6]!.m}월 ${week[6]!.d}일`,
      days: week.map((d, i) => ({ dow: WEEK[i]!, date: d.d, today: i === t.day })), events: [], allDay },
    candidates: [], fleet: { subWorkers: [] }, tools: [],
    activity: turns.map(x => ({ time: x.time, text: x.label, turn: x.turn, undone: x.undone })),
    usage: { spent: "모름", limit: "—", fraction: 0, parts: [] },
    segments: [], board,
    notes: { tree, pages, defaultId: firstPage },
    study,
    proposals: s.proposals.map(p => ({ ...p, pending: p.steps.filter(x => x.status === "pending").length, accepted: p.steps.filter(x => x.status === "accepted").length })),
    undo: turns.find(x => !x.undone) ?? null,
    sources: {},
    materials: materialViews(s, input.analyses),
    readback: null,
    prefs: s.prefs,
    passed: s.passed,
    mascot: { ...mascot, src: input.art?.[mascot.pose] ?? "" },
  };
}
