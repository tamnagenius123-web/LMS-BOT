// Pure live view-model builder (DP03.2): the normal URL's ViewModel comes only from the student's real sources —
// GET /api/student/overview (course name, weekday schedule text, room; read once per load by student-live and handed
// over through its onOverview hook) and GET /api/student/connection (connection, verification and collection status)
// — plus the student's own local edits (board, notes, materials, marks, prefs, passed suggestions).
//
// Truthfulness (LIVE-01B, BA10 wording, AGENTS.md domain invariants): nothing here reads the synthetic fixtures.
// Every area without a real source is flagged in `availability` with a Korean reason naming what is missing, and its
// lists are empty. Waiting or uncertain never renders as done: a course is 'collected' and the run 'complete' only when
// the connection view carries a persisted round that says so (collection.result, a projection of a stored snapshot);
// newCount requires a measured diff against a prior round; no clock time is invented for a class (contracts/timetable.ts).
//
// Mapping (one place, so options never derive it themselves):
//   phase   from the connection view (and the overview's 401):  checking · signed-out · rejected · needs-user · reauth ·
//           unverified · server-unavailable · verified
//   courses overview.ready only. With a stored round (collection.result, matched by courseKey === course id — the
//           collector's timetable key): 수집 완료 · 로그인 확인 필요 · 수집 실패 (+ the fault), a course outside the round
//           결과 모름; a round kept after a newer attempt failed (blocked + reason) is labelled 이전. Without a round:
//           'queued' with 공지 수집 전 · 수집 막힘 · 결과 모름. Stages all 'none', meetings from the schedule text.
//   run     the round's headline (same words as the account panel, student-connect describeRound) with its success
//           words counted over the timetable — 수집 완료 only when every timetable course was collected, 일부 when some
//           were, 결과 모름 (ratio 모름, round null) when it covers none of them, 확인 중 while the timetable is unread —
//           or, without a round, collection.status (요청됨 · 결과 모름 for committed); a timed receipt supplies the window and duration; no id,
//           cost or budget. Its availability reason says the round misses this timetable's courses only over a
//           read timetable with courses (runReason)
//   session checking · expired (signed out, rejected, needs the student, reauth, a round waiting for the school login) ·
//           unknown (+ the server's reason) · valid for a verified account whose overview is ready or awaiting_collection
//   needs   at most one (see needsFor): an account need opens the connection gate in place ({kind:"connect"}, DP03.3), a
//           retry need goes to the settings view; needsCount says how to print the count
//   mascot  waiting-you when the student must act · reading while checking · oops when a server cannot answer or
//           collection is blocked or failed · done for a fully collected timetable · idle-wave when connected and ready
//           (부분 완료 for a round over part of the timetable)
import { AREAS, materialViews, needsCount, SESSION_WORD } from "./model.js";
import { projectStudentInbox } from "../live/inbox.js";
import { kst, pad, timetableReference } from "./kst.js";
import { periodsConsecutive, SOONGSIL_PERIOD_TABLE, weekdayOfDate, type PeriodTable, type Weekday } from "../../../../packages/contracts/src/timetable.js";
import type {
  AllDayFixture, AppState, Area, Availability, BoardView, CandidateView, ClassView, CourseMeeting, CourseStatus, CourseView, LiveCapabilities, LiveConnection, LivePhase,
  LiveSnapshot, MascotArt, MascotPose, MaterialAnalysis, NeedView, NotePageView, RunView, SessionState, StatusTone, StudentConnectionView,
  StudentCourse, StudentOverview, StudyView, Swatch, ViewModel, WeekEventView,
} from "./types.js";

import { usageView } from "../live/usage.js";
import { judgeCancellations } from "../live/class-cancellations.js";
import type { CourseCancellation } from "../live/course-dates.js";

export { AREAS };

export interface LiveModelInput {
  appliedCalendar?: LiveSnapshot["appliedCalendar"];
  usage?: LiveSnapshot["usage"];
  courseDates?: LiveSnapshot["courseDates"];
  studyDrafts?: LiveSnapshot["studyDrafts"];
  /** null: not read yet, or cleared by an account change. */
  overview: StudentOverview | null;
  connection: LiveConnection;
  inbox?: LiveSnapshot["inbox"];
  inboxEpoch?: number;
  proposalProgress?: LiveSnapshot["proposalProgress"];
  now: Date;
  /** Local state; only the student's own slices are read (board, notes, materials, marks, published, unsaved, prefs, passed, turns). */
  state: AppState;
  analyses: Map<string, MaterialAnalysis>;
  art?: MascotArt;
  /** DP04.5: the browser is offline (live/source.ts snapshot; core passes the snapshot through as it is). The stored reads
   *  stay; every network-backed area says it is offline, and nothing waits on a read that cannot be sent. */
  offline?: boolean;
}

/** The one phase mapping (DP03.3 exports it for the onboarding flow; nothing else derives a phase). */
export function livePhase({ overview: o, connection: c }: LiveSnapshot): LivePhase {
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

/** The live default route for an empty hash: today once anything has answered (DP03.3: a student who is not connected
 *  stands on today too, where the onboarding stage and the needs band open the connection gate in place), null while
 *  nothing has answered yet. */
export function liveDefaultView(snapshot: LiveSnapshot): "today" | null {
  return livePhase(snapshot) === "checking" ? null : "today";
}

// ---------- time (KST) ----------
const WEEK = ["월", "화", "수", "목", "금", "토", "일"] as const;
const DAY_MS = 86_400_000;

// ---------- timetable meetings (U29.2) ----------
const DAY_OF: Record<Weekday, number> = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };
const weekdayIndex = (date: string): number => DAY_OF[weekdayOfDate(date) ?? "mon"];
const minutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** The overview's structured meetings, as they are. Clock times are kept only under a published period table (the
 *  gateway already refuses any other); the period wording is never parsed. */
function meetingsOf(c: StudentCourse, published: boolean): CourseMeeting[] {
  return (c.meetings ?? []).map(m => ({ day: DAY_OF[m.dayOfWeek], dow: WEEK[DAY_OF[m.dayOfWeek]]!, period: m.periodText, room: m.room,
    start: published ? m.start : null, end: published ? m.end : null }));
}
/** The next class: today's only until its known end has passed; named by its clock time when the table gave one. */
function nextMeeting(meetings: CourseMeeting[], today: number, now: number): string {
  if (!meetings.length) return "";
  const ahead = (m: CourseMeeting) => { const d = (m.day - today + 7) % 7; return d === 0 && m.end && minutes(m.end) <= now ? 7 : d; };
  const next = [...meetings].sort((a, b) => ahead(a) - ahead(b) || (a.start ? minutes(a.start) : -1) - (b.start ? minutes(b.start) : -1))[0]!;
  return `${ahead(next) === 0 ? "오늘" : next.dow} ${next.start ?? next.period}`;
}
/** The period table an overview names, when this build holds that exact version; only it can say two periods are
 *  consecutive. Any other version still gives clock times, but each period stays its own block. */
function heldTable(o: StudentOverview | null): PeriodTable | null {
  return o?.status === "ready" && o.periodTable?.status === "published" && o.periodTable.version === SOONGSIL_PERIOD_TABLE.version
    ? SOONGSIL_PERIOD_TABLE : null;
}
/** Where the clock times came from, printed wherever they appear. */
function periodCitation(o: StudentOverview | null): string | null {
  if (o?.status !== "ready" || o.periodTable?.status !== "published") return null;
  const { url, retrievedOn } = o.periodTable.source, host = new URL(url).hostname;
  return `${host.endsWith("ssu.ac.kr") ? "u-Saint 시간표" : host} 기준 · ${retrievedOn}`;
}
interface ClassBlock { courseId: string; title: string; ci: number; day: number; start: string; end: string; periods: string[]; rooms: string[] }
/** A course's timed meetings on one day as blocks: a period joins the block before it only when the held table lists
 *  it directly after that block's last period. */
function classBlocks(courses: readonly CourseView[], table: PeriodTable | null): ClassBlock[] {
  const out: ClassBlock[] = [];
  courses.forEach((course, ci) => {
    const timed = course.meetings.filter(m => m.start && m.end).sort((a, b) => a.day - b.day || minutes(a.start!) - minutes(b.start!));
    let last: ClassBlock | null = null;
    for (const m of timed) {
      if (last && last.day === m.day && table && periodsConsecutive(table, last.periods.at(-1)!, m.period)) {
        last.end = m.end!; last.periods.push(m.period); if (m.room && !last.rooms.includes(m.room)) last.rooms.push(m.room);
        continue;
      }
      last = { courseId: course.id, title: course.name, ci, day: m.day, start: m.start!, end: m.end!, periods: [m.period], rooms: m.room ? [m.room] : [] };
      out.push(last);
    }
  });
  return out.sort((a, b) => a.day - b.day || minutes(a.start) - minutes(b.start) || a.ci - b.ci);
}
const hours = (hhmm: string): number => minutes(hhmm) / 60;

const SWATCHES: readonly Swatch[] = ["sky", "lilac", "peach", "mint", "lemon", "rose"];
type Collection = StudentConnectionView["collection"];
type Round = NonNullable<Collection["result"]>;
type RoundCourse = Round["courses"][number];
type CourseWord = { status: CourseStatus; word: string; tone: StatusTone; detail: string; caption: string };
const COURSE_WORD: Record<Collection["status"], { word: string; detail: string }> = {
  not_started: { word: "공지 수집 전", detail: "" },
  blocked: { word: "수집 막힘", detail: "수집이 막혔어요" },
  committed: { word: "결과 모름", detail: "수집 결과를 아직 읽을 수 없어요" },
};

// ---------- the stored round (connection view collection.result) ----------
// Its words are the embedded account panel's (student-connect.ts describeRound / describeConnection), which sits on the
// same screen; tests/web-live-model.test.ts (assertAgrees) pins the agreement.
/** `retained`: collection 'blocked' with a reason or fault next to a result is the previous round, kept after a newer attempt
 *  failed without a receipt (gateway recordCollection; student-connect describes it the same way). */
export interface RoundRead { result: Round; retained: boolean }
/** The stored round as the needs, the mascot and the onboarding gate read it (one place). */
export function roundOf(col: Collection | null): RoundRead | null {
  return col?.result ? { result: col.result, retained: col.status === "blocked" && !!(col.reason || col.fault) } : null;
}
const ROUND_COURSE: Record<RoundCourse["status"], Omit<CourseWord, "detail" | "caption">> = {
  collected: { status: "collected", word: "수집 완료", tone: "ok" },
  "awaiting-auth": { status: "awaiting-auth", word: "로그인 확인 필요", tone: "need" },
  failed: { status: "failed", word: "수집 실패", tone: "fail" },
};
const FAULT: Record<NonNullable<RoundCourse["fault"]>, string> = {
  reauth_required: "학교 로그인을 다시 확인해 주세요", source_unavailable: "학교 자료에 접근하지 못했어요",
  request_budget_exhausted: "오늘 수집할 수 있는 양을 모두 사용했어요 · 다음 날 다시 시도해 주세요",
  invalid_output: "학교 자료를 확인하지 못했어요", conflicting_target: "시간표의 과목 연결을 확인해 주세요",
  page_limit_reached: "남은 자료는 다음 수집에서 이어서 확인할 수 있어요",
};
export const hasCourse = (r: RoundRead | null, status: RoundCourse["status"]): boolean => !!r?.result.courses.some(c => c.status === status);
type RunWords = { verdict: string; label: string; phase: RunView["phase"]; headline: string | null };
/** null: the overview has not answered yet, so the timetable's courses are not known here (audit r2 #2). */
type Timetable = StudentOverview | null;
/** The stored round's words for this timetable. `collected` and `covered` count timetable courses only (collected in
 *  the round · in the round at all). Failure and login words are about the account and hold whatever the round covers
 *  (the panel says them too, and the session and needs follow them). Success words are claims about courses, so they are
 *  counted over the timetable (audit r2): 수집 완료 only when the round collected every timetable course, 일부 when it
 *  collected some, and 결과 모름 when it covers none — a round over other courses, such as last term's after a rollover or
 *  any round before a timetable is stored, says nothing about this one. While the timetable is still being read they wait
 *  for it (확인 중), as the summary and the mascot do. `headline` is the panel's sentence for the same words
 *  (student-connect describeRound) without the final period; null where the round says nothing here. */
function roundWords(r: RoundRead, collected: number, covered: number, total: number, o: Timetable): RunWords {
  if (r.retained) return { verdict: "수집 실패", label: "수집 실패 · 이전 결과", phase: "failed", headline: "수집을 마치지 못했어요" };
  switch (r.result.status) {
    case "awaiting-auth": return { verdict: "로그인 확인 필요", label: "로그인 확인 필요", phase: "stopped", headline: "수집하려면 학교 로그인 확인이 필요해요" };
    case "failed": return { verdict: "수집 실패", label: "수집 실패", phase: "failed", headline: "수집을 마치지 못했어요" };
    case "collected": case "partial":
      if (o === null) return { verdict: "확인 중", label: "수집 결과 확인 중", phase: "stopped", headline: null };
      if (r.result.status === "collected" && total > 0 && collected === total)
        return { verdict: "수집 완료", label: "수집 완료", phase: "complete", headline: "수집이 완료됐어요" };
      if (collected) return { verdict: "일부 수집", label: "일부 과목 수집", phase: "partial", headline: "일부 과목의 수집을 마쳤어요" };
      if (covered) return { verdict: "일부만 진행", label: "일부만 진행", phase: "partial", headline: "수집이 일부만 진행됐어요" };
      return { verdict: "결과 모름", label: "수집 결과 모름", phase: "stopped", headline: total ? "저장된 수집 기록에 이 시간표의 과목이 없어요" : null };
  }
}
/** A blocked collection's reason as the student reads it: the gateway's and collector's Korean reasons as they are; an
 *  internal code is never shown (student-connect hides it too). The onboarding gate prints it the same way. */
export function collectReason(reason: string | null, fault?: Collection["fault"]): string {
  if (fault) return FAULT[fault];
  if (reason && /[가-힣]/u.test(reason)) return reason;
  return reason === "source_unavailable" ? "학교 자료에 접근하지 못했어요 · 잠시 후 다시 시도해 주세요" : "수집을 마치지 못했어요 · 잠시 후 다시 시도해 주세요";
}

/** `detail` is the course's own reason without its word (CourseView.detail); `caption` is the one line with both. */
function courseWord(collection: Collection | null, round: RoundRead | null, entry: RoundCourse | undefined, tail: string): CourseWord {
  // 'queued' is the one status that is neither done nor running; statusWord, detail and caption carry the truth.
  if (!round) {
    const w = collection ? COURSE_WORD[collection.status] : { word: "모름", detail: "수집 상태 모름" };
    return { status: "queued", word: w.word, tone: "queue", detail: w.detail, caption: [w.detail || w.word, tail].join(" · ") };
  }
  if (!entry) {
    const detail = round.retained ? "이전 수집 결과에도 없어요" : "이번 수집 결과에 없어요";
    return { status: "queued", word: "결과 모름", tone: "queue", detail, caption: `${detail} · ${tail}` };
  }
  const w = ROUND_COURSE[entry.status], before = round.retained ? "이전 수집 결과" : null, fault = entry.fault ? FAULT[entry.fault] : null;
  return { ...w, detail: [before, fault].filter(Boolean).join(" · "), caption: [before, w.word, fault, tail].filter(Boolean).join(" · ") };
}

/** DP04.5 (#961): the stored inbox's word on one course, used only where the stored round gives no count for it. */
type InboxCourses = { baseline: boolean; complete: boolean; byKey: Map<string, { known: boolean; items: number }> };
function inboxCourses(read: LiveModelInput["inbox"]): InboxCourses | null {
  if (read?.kind !== "ready") return null;
  const v = read.value;
  return { baseline: v.baseline, complete: v.cursor === null,
    byKey: new Map(v.courses.map(c => [c.courseKey, { known: c.state === "known", items: c.items.length }])) };
}

function courseViews(o: StudentOverview | null, collection: Collection | null, today: number, now: number, inbox: InboxCourses | null = null): CourseView[] {
  if (o?.status !== "ready") return [];
  const published = o.periodTable?.status === "published";
  // The round's courseKey is the collector's timetable key, which the overview projects as the course id
  // (workers/collector/src/student-timetable-overview.ts, timetable.ts bindings): matched by equality only.
  const round = roundOf(collection), byKey = new Map(round?.result.courses.map(c => [c.courseKey, c]) ?? []);
  return o.courses.map((c, i) => {
    const entry = byKey.get(c.id);
    let firstCollection = entry?.status === "collected" && typeof entry.added === "number" && !round?.result.baselineRoundId;
    let newCount = entry?.status === "collected" && round?.result.baselineRoundId ? entry.added ?? null : null;
    // No count from the round: a course the inbox read is 첫 수집 in a baseline round, or its item count once the whole
    // list was read (the inbox lists exactly the round's added and changed originals); otherwise 모름.
    const read = inbox?.byKey.get(c.id);
    if (!firstCollection && newCount === null && read?.known && (!entry || entry.status === "collected")) {
      if (inbox!.baseline) firstCollection = true;
      else if (inbox!.complete) newCount = read.items;
    }
    const counts = firstCollection ? "첫 수집" : newCount === null ? "새 항목 모름" : `새 항목 ${newCount}개`;
    const tail = newCount !== null && entry?.changed != null ? counts + ` · 변경 ${entry.changed}개` : counts;
    const meetings = meetingsOf(c, published), w = courseWord(collection, round, entry, tail);
    return {
      id: c.id, name: c.name, swatch: SWATCHES[i % SWATCHES.length]!, glyph: [...c.name.trim()][0] ?? "·",
      schedule: c.schedule ?? "", room: c.room ?? "", status: w.status, statusWord: w.word, tone: w.tone,
      newCount, firstCollection, stages: ["none", "none", "none", "none"], caption: w.caption, detail: w.detail, collectedAt: "", resumedAt: null,
      next: nextMeeting(meetings, today, now), due: "", cost: "$—", meetings,
    };
  });
}

// ---------- availability ----------
const A = (state: Availability["state"], reason = ""): Availability => ({ state, reason });
/** DP04.5: before a verified account, an area the live source does read (the stored inbox, date candidates from bodies,
 *  the proposal record) says what the student does to see it — never that the server path is 연결 전. */
const UNTIL_VERIFIED: Record<Exclude<LivePhase, "verified">, string> = {
  // checking: nothing for these areas is requested before the account is known, so they are not 'loading'.
  checking: "학생 계정을 확인한 뒤", "signed-out": "학생 계정을 연결하면", rejected: "학교 로그인을 마치면", "needs-user": "학교 로그인을 마치면", reauth: "학교 로그인을 마치면",
  unverified: "학교 로그인이 확인되면", "server-unavailable": "",
};
function untilVerified(phase: LivePhase, what: string, tail = ""): Availability | null {
  if (phase === "verified") return null;
  // `what` is an object phrase ending in 을/를 ("저장된 공지·과제를").
  const text = phase === "server-unavailable" ? `연결 상태를 확인하지 못해 ${what} 읽지 않았어요`
    : `${UNTIL_VERIFIED[phase]} ${what} 보여 줘요`;
  return A("unavailable", tail ? `${text} · ${tail}` : text);
}
const MISSING = {
  // DP04.42: production always reads GET /api/student/inbox (live/boot.ts); this is a source with no inbox reader.
  inbox: "공지·과제를 읽지 않았어요 · 새 항목은 0이 아니라 모름",
  deadlines: "시간표를 읽은 뒤 공지·과제 본문에서 날짜 후보를 찾아요",
  study: "복습 노트 초안을 지금 확인할 수 없어요",
  classes: "교시 시각이 아직 없어요 · 시간표의 요일과 교시만 알아요",
  calendar: "요일과 교시만 보여요 · 수업 시각은 아직 없어요",
  notes: "새 노트 만들기는 아직 연결 전이에요 · 과목별 강의 노트는 설정에서 써요",
  board: "보드가 비어 있어요 · 직접 붙인 카드와 메모만 이 브라우저에 저장돼요",
  // collection.result is the per-course channel (main #789/#792): without a stored round only that round is missing.
  // DP04.42: a round carries its own startedAt/finishedAt (roundTiming); paid runs are priced per run (GET /api/student/runs),
  // and nothing sums them per collection round, so only that total is missing.
  run: "저장된 수집 기록이 없어 수집 시각과 과목별 결과는 모름",
  runTimed: "과목별 결과는 마지막 수집 기록이에요 · 수집 한 번의 비용 합계는 아직 없어요",
  runWithRound: "이 수집 기록에는 시각이 없어요 · 과목별 결과는 마지막 수집 기록이에요 · 새 항목 수는 모름",
  runUnscoped: "저장된 수집 기록에 이 시간표의 과목이 없어 과목별 결과는 모름",
  runReading: "시간표를 확인하는 중이라 과목별 결과는 아직 모름",
  runUnread: "시간표를 읽지 못해 과목별 결과는 모름",
  runNoTimetable: "저장된 시간표가 없어 과목별 결과는 모름",
  runNoCourse: "시간표에 과목이 없어 과목별로 보여 줄 결과가 없어요",
  // DP04.42: notices (inbox) and date candidates (deadlines) are served and shown in their own areas; this queue holds
  // account actions and study drafts only, so it says what it does not gather instead of calling them 연결 전.
  needsEmpty: "학생 계정에서 할 일은 없어요 · 공지·과제와 마감 날짜 후보는 이 목록에 모으지 않아요",
  needsNoDrafts: "학생 계정에서 필요한 조치는 없어요 · 복습 노트 초안을 지금 확인할 수 없어요 · 공지·과제와 마감 날짜 후보는 이 목록에 모으지 않아요",
} as const;
/** What a verified connection can read (DP03.3): the stored timetable, original notices and (DP04.42) the deadline candidates that
 *  POST /api/student/course-notices {action:"dates"} composes from bodies — candidates, never confirmed deadlines. The gate's
 *  and the landing's '지금 바로 보이는 것' and '준비 중' come from this one value; flip it when a server capability lands. */
export const LIVE_CAPABILITIES: Readonly<LiveCapabilities> = Object.freeze({ timetable: true, notices: true, deadlines: true });

function roundTiming(result?: Round) {
  if (!result?.startedAt || !result.finishedAt) return null;
  const stamp = (iso: string) => {
    const t = kst(new Date(iso));
    return `${t.m}/${t.d} ${pad(t.hh)}:${pad(t.mi)}`;
  };
  const seconds = Math.floor((Date.parse(result.finishedAt) - Date.parse(result.startedAt)) / 1000);
  const end = stamp(result.finishedAt);
  return { end, window: `${stamp(result.startedAt)} ~ ${end} KST`,
    duration: seconds === 0 ? "1초 미만" : seconds < 60 ? `${seconds}초` : `${Math.floor(seconds / 60)}분 ${seconds % 60}초` };
}

/** The verified run's reason (availability.run). A stored round that covers no timetable course is said to miss this
 *  timetable's courses only over a timetable that was read and has courses (audit r2 #2): unread, unreadable or not stored,
 *  which courses the timetable has is not known here, and the panel beside it may well be reporting them collected. */
function runReason(o: Timetable, stored: RoundRead | null, measured: boolean): string {
  if (!stored) return MISSING.run;
  if (measured && stored.result.startedAt && stored.result.finishedAt) return MISSING.runTimed;
  if (measured) return MISSING.runWithRound;
  if (o === null) return MISSING.runReading;
  switch (o.status) {
    case "ready": return o.courses.length ? MISSING.runUnscoped : MISSING.runNoCourse;
    case "awaiting_collection": return MISSING.runNoTimetable;
    default: return MISSING.runUnread;
  }
}

/** DP04.29: one scoped copy per (read, timetable) pair, so an unchanged read keeps its identity across model builds (the
 *  calendar element re-renders, and moves focus, only when the object it is handed changes). */
const scopedCache = new WeakMap<object, { scope: string; value: unknown }>();
function scoped<T extends object>(read: T, scope: string, make: (read: T) => T): T {
  const hit = scopedCache.get(read);
  if (hit && hit.scope === scope) return hit.value as T;
  const value = make(read);
  scopedCache.set(read, { scope, value });
  return value;
}

function coursesAvailability(o: StudentOverview | null, phase: LivePhase): Availability {
  if (o === null) return phase === "signed-out" ? A("unavailable", "학생 계정을 연결하기 전이에요 · 연결 전에는 시간표를 표시하지 않아요") : A("loading", "시간표를 확인하고 있어요");
  switch (o.status) {
    // DP04.29: collected, and the school listed no course for the term. Without an academic calendar this is either a
    // vacation or the days before the LMS lists the new term's courses; the words are true for both.
    case "ready": return o.courses.length ? A("ok")
      : A("empty", `${o.term ? o.term.label + " " : "이번 학기 "}시간표에 과목이 없어요 · 방학이거나 학교가 아직 과목을 올리지 않았을 수 있어요`);
    // No timetable exists yet: its course count is 모름, not a measured 0 (only 'empty' — a stored timetable with no
    // course — may be counted). The words follow student-live's own message in the account panel.
    case "disconnected": return A("unavailable", "LMS가 아직 연결되지 않았어요 · 연결한 뒤 시간표를 볼 수 있어요");
    case "awaiting_collection": return A("unavailable", "아직 저장된 시간표가 없어요 · 설정에서 수집을 시작하거나 다시 시도해 주세요");
    case "sign_in_required": return A("unavailable", "학생 계정 연결이 필요해요 · 연결 전에는 시간표를 표시하지 않아요");
    case "reauth_required": return A("unavailable", "LMS 연결이 만료됐어요 · 다시 인증한 뒤 볼 수 있어요");
    case "forbidden": return A("unavailable", "학교 로그인이 확인되기 전이라 시간표를 볼 수 없어요");
    // a network failure and a 200 whose body could not be read both land here: say only what is known
    case "unavailable": return A("unavailable", "시간표를 읽지 못했어요 · 응답을 받지 못했거나 읽을 수 없었어요 · 미리보기 데이터로 대신 표시하지 않아요");
  }
}

// ---------- needs (at most one) ----------
// DP03.3: an account need opens the connection gate in place (its words say so: '…하러 가기', never 설정); a retry need
// goes to the settings view, where the account panel's own retry buttons are. This is the only place a target is set.
const SETTINGS = { kind: "view", view: "settings" } as const;
const CONNECT = { kind: "connect" } as const;
function need(id: string, key: "account" | "retry", chip: string, title: string, why: string, consequence: string, primary: string): NeedView {
  return { id, key, chip, title, meta: key === "account" ? "학생 계정" : "설정 · 학생 계정", why, consequence, primary,
    target: key === "account" ? CONNECT : SETTINGS, courseIds: [], rank: 1, wait: null };
}
function needsFor(phase: LivePhase, o: StudentOverview | null, c: LiveConnection): NeedView[] {
  const view = typeof c === "object" && c !== null ? c : null;
  const reason = view?.verification.reason ?? null;
  switch (phase) {
    case "checking": return [];
    case "signed-out": return [need("need-account-connect", "account", "계정 연결", "학생 계정을 연결해 주세요",
      "연결하기 전에는 시간표와 수집 상태를 읽을 수 없어요", "연결 전에는 실제 정보를 하나도 표시하지 않아요", "계정 연결하러 가기")];
    case "rejected": return [need("need-account-rejected", "account", "다시 연결", "학교 로그인이 거부됐어요 · 다시 연결해 주세요",
      reason ?? "거부 사유가 전달되지 않았어요", "다시 연결하기 전에는 아무것도 읽지 않아요", "다시 연결하러 가기")];
    case "needs-user": return [need("need-account-action", "account", "학교 로그인", "학교 로그인을 직접 마쳐 주세요",
      reason ?? "학교 로그인 페이지에서 추가 확인이 필요해요", "로그인을 마치기 전에는 시간표와 공지를 읽지 않아요", "로그인 확인하러 가기")];
    case "reauth": return [need("need-account-reauth", "account", "다시 인증", "LMS 연결이 만료됐어요 · 다시 인증해 주세요",
      "학교 계정에서 다시 인증해야 시간표를 읽을 수 있어요", "다시 인증하기 전에는 시간표를 표시하지 않아요", "다시 연결하러 가기")];
    case "unverified": return [need("need-account-verify", "account", "로그인 확인", "학교 로그인을 아직 확인하지 못했어요",
      "로그인 정보는 저장됐지만 지금은 학교 로그인을 확인할 수 없어요",
      "확인되기 전에는 시간표와 공지를 읽지 않아요", "로그인 다시 확인하러 가기")];
    case "server-unavailable": return [need("need-account-unreadable", "retry", "상태 모름", "연결 상태를 확인하지 못했어요",
      "서버 응답을 받지 못했거나 읽을 수 없어 학생 계정 상태를 모르는 채로 두었어요", "확인되기 전에는 실제 정보를 추측해서 보여주지 않아요", "설정에서 다시 확인")];
    case "verified": {
      // In the panel's order of recovery: a failed attempt, the school login a round waits for, failed courses,
      // collecting at all, and a timetable that is still not stored (overview awaiting_collection).
      const col = view!.collection, round = roundOf(col), absent = o?.status === "awaiting_collection";
      if (col.fault === "reauth_required") return [need("need-account-relogin", "account", "로그인 확인", "학교 로그인을 다시 확인해 주세요",
        "수집하려면 학교 로그인 확인이 필요해요 · 로그인을 다시 확인해도 수집이 자동으로 시작되지는 않아요",
        "저장된 시간표와 이전 수집 결과는 유지돼요 · 새 공지·과제는 다시 확인한 뒤 읽을 수 있어요", "로그인 다시 확인하러 가기")];
      if (col.status === "blocked" && (!round || round.retained)) return [need("need-account-blocked", "retry", "수집 막힘", "수집이 막혔어요",
        collectReason(col.reason, col.fault), "막힌 동안 새 공지·과제는 모름으로 남아요", "설정에서 다시 시도")];
      if (hasCourse(round, "awaiting-auth")) return [need("need-account-relogin", "account", "로그인 확인", "학교 로그인을 다시 확인해 주세요",
        "수집하려면 학교 로그인 확인이 필요해요 · 로그인을 다시 확인해도 수집이 자동으로 시작되지는 않아요",
        "확인하기 전에는 그 과목의 새 공지·과제를 읽지 않아요", "로그인 다시 확인하러 가기")];
      if (hasCourse(round, "failed")) return [need("need-account-failed", "retry", "다시 수집",
        round!.result.status === "failed" ? "수집을 마치지 못했어요" : "수집하지 못한 과목이 있어요",
        "이미 저장된 자료는 유지돼요 · 실패한 과목만 다시 수집할 수 있어요", "다시 수집하기 전에는 그 과목의 새 공지·과제는 모름이에요",
        "설정에서 실패한 과목 다시 수집")];
      if (col.status === "not_started") return [need("need-account-collect", "account", "수집 시작", "수집을 시작해 주세요",
        absent ? "학교 로그인은 확인됐어요 · 아직 저장된 시간표가 없어요" : "학교 로그인은 확인됐어요 · 아직 수집을 요청하지 않았어요",
        absent ? "수집 전에는 시간표도 공지·과제도 보여줄 수 없어요" : "수집 전에는 공지·과제를 읽지 않아요", "수집 시작하러 가기")];
      if (absent) return [need("need-account-timetable", "retry", "다시 수집", "아직 저장된 시간표가 없어요",
        "수집을 요청했지만 저장된 시간표가 없어요 · 설정에서 수집을 다시 시도할 수 있어요",
        "시간표가 저장되기 전에는 과목과 공지를 보여줄 수 없어요", "설정에서 다시 수집")];
      return [];
    }
  }
}

function sessionFor(phase: LivePhase, o: StudentOverview | null, c: LiveConnection): { state: SessionState; reason: string | null } {
  const view = typeof c === "object" && c !== null ? c : null, reason = view?.verification.reason ?? null;
  switch (phase) {
    case "checking": return { state: "checking", reason: null };
    case "signed-out": case "reauth": return { state: "expired", reason: null };
    case "rejected": case "needs-user": return { state: "expired", reason };
    case "unverified": return { state: "unknown", reason };
    case "server-unavailable": return { state: "unknown", reason: null };
    case "verified":
      // The latest attempt outranks a historical receipt. A non-auth failure is no fresh school-session probe.
      if (view!.collection.fault) return { state: view!.collection.fault === "reauth_required" ? "expired" : "unknown",
        reason: FAULT[view!.collection.fault] };
      if (o === null) return { state: "checking", reason: null };
      // A stored round with courses waiting for the school login says the login lapsed.
      if (hasCourse(roundOf(view!.collection), "awaiting-auth")) return { state: "expired", reason: null };
      // awaiting_collection is answered only for a session issued after a verified school login (gateway #753,
      // studentMemoryVerified) whose timetable is not stored yet: the same evidence as a ready overview.
      return { state: o.status === "ready" || o.status === "awaiting_collection" ? "valid" : "unknown", reason: null };
  }
}

/** `run`: the run's words for this timetable (roundWords); `collected`: timetable courses the stored round collected. */
function mascotFor(phase: LivePhase, o: StudentOverview | null, c: LiveConnection, run: RunView["phase"], collected: number): { pose: MascotPose; word: string } {
  const waiting = { pose: "waiting-you", word: "나를 기다림" } as const;
  switch (phase) {
    case "signed-out": case "rejected": case "needs-user": case "reauth": return waiting;
    case "checking": return { pose: "reading", word: "확인 중" };
    case "server-unavailable": return { pose: "oops", word: "서버 확인 불가" };
    case "unverified": return { pose: "oops", word: "로그인 확인 불가" };
    case "verified": {
      if ((c as StudentConnectionView).collection.fault === "reauth_required") return waiting;
      if (o === null) return { pose: "reading", word: "확인 중" };
      if (o.status === "unavailable") return { pose: "oops", word: "서버 확인 불가" };
      if (o.status === "forbidden") return { pose: "oops", word: "조회 불가" };
      const col = (c as StudentConnectionView).collection, round = roundOf(col), absent = o.status === "awaiting_collection";
      if (col.status === "blocked" && (!round || round.retained)) return { pose: "oops", word: "수집 막힘" };
      if (hasCourse(round, "awaiting-auth")) return waiting;
      if (hasCourse(round, "failed")) return { pose: "oops", word: collected ? "부분 완료" : "수집 실패" };
      if (col.status === "not_started" || absent) return waiting;
      // done only for a timetable the round collected in full; a round over part of it (a course outside it is 결과 모름)
      // is 부분 완료 (mascot README row 7), and a round over none of it is not this timetable's (roundWords)
      if (run === "complete") return { pose: "done", word: "수집 완료" };
      if (run === "partial") return { pose: "idle-wave", word: "부분 완료" };
      return { pose: "idle-wave", word: o.status === "ready" && o.courses.length ? "연결됨" : "시간표 없음" };
    }
  }
}

const VERDICT: Record<Exclude<LivePhase, "verified">, string> = {
  checking: "확인 중", "signed-out": "연결 전", rejected: "로그인 필요", "needs-user": "로그인 필요", reauth: "로그인 필요",
  unverified: "확인 대기", "server-unavailable": "모름",
};
const RUN_WORD: Record<Collection["status"], { verdict: string; label: string }> = {
  not_started: { verdict: "수집 전", label: "수집 전" },
  blocked: { verdict: "수집 막힘", label: "수집 막힘" },
  committed: { verdict: "요청됨 · 결과 모름", label: "수집 요청됨" },
};
function summaryFor(phase: LivePhase, o: StudentOverview | null, total: number, headline: string | null, courses: Availability,
  inbox: Availability | null): string {
  switch (phase) {
    case "checking": return "학생 계정 상태를 확인하고 있어요";
    case "signed-out": return "학생 계정을 연결하기 전이라 보여 줄 실제 정보가 없어요";
    case "rejected": return "학교 로그인이 거부돼 아무것도 읽지 않았어요";
    case "needs-user": case "reauth": return "학교 로그인을 마쳐야 시간표와 공지를 읽을 수 있어요";
    case "unverified": return "학교 로그인을 확인하지 못해 시간표와 공지를 읽지 않았어요 · 새 항목은 0이 아니라 모름";
    case "server-unavailable": return "연결 상태를 확인하지 못했어요 · 새 항목은 0이 아니라 모름";
    case "verified": {
      if (o === null) return "시간표를 확인하고 있어요";
      // The stored inbox answered: say so, but a new-item count still needs a measured diff (never claimed here).
      const notices = inbox?.state === "ok" ? "저장된 공지·과제를 보여 줘요 · 새 항목 수는 모름"
        : inbox?.state === "loading" ? "공지·과제를 확인하고 있어요 · 새 항목 수는 모름"
        : "공지·과제는 아직 읽어 오지 못해 새 항목은 모름";
      const tail = total ? `시간표 ${total}과목 · ${notices}` : `${courses.reason} · 새 항목은 모름`;
      return headline ? `${headline} · ${tail}` : tail;
    }
  }
}

/** What the live 수집 기록 panel (ctx.ui.renderReadback) prints: the stored round per course, in the same words as the
 *  course chips and the account panel, or why there is none (availability.run.reason). Never the synthetic DemoReadback,
 *  never '아직 연결 전' beside a stored round. */
export function liveReadback(m: Pick<ViewModel, "run" | "courses" | "availability">): { headline: string | null; lines: string[]; note: string } {
  if (!m.run.round) return { headline: null, lines: [], note: m.availability.run.reason };
  return { headline: `${m.run.verdict} · ${m.run.ratio}`, note: m.availability.run.reason,
    lines: m.courses.map(c => `${c.name} · ${c.statusWord}${c.detail ? ` — ${c.detail}` : ""}`) };
}

/** The areas whose data is this browser's own (never read from the server): offline changes nothing about them. */
const LOCAL_AREAS: ReadonlySet<Area> = new Set(["board", "notes"]);
const OFFLINE = { kept: "오프라인 · 마지막으로 읽은 내용이에요", unread: "오프라인이라 지금은 읽을 수 없어요",
  summary: "오프라인이에요 · 다시 연결되면 새로 읽어요" } as const;
function offlineAvailability(av: Availability): Availability {
  if (av.state === "ok" || av.state === "empty") return A(av.state, av.reason ? `${OFFLINE.kept} · ${av.reason}` : OFFLINE.kept);
  return A("unavailable", OFFLINE.unread);
}

export function buildLiveViewModel(input: LiveModelInput): ViewModel {
  const model = buildOnlineViewModel(input);
  if (!input.offline) return model;
  const availability = Object.fromEntries(AREAS.map(area => [area, LOCAL_AREAS.has(area) ? model.availability[area]
    : offlineAvailability(model.availability[area])])) as Record<Area, Availability>;
  // Before anything answered there is nothing stored to show; the summary says why rather than 'checking' forever.
  const unread = input.connection === null || input.connection === "unavailable";
  return { ...model, availability, loading: false,
    needsCount: needsCount("live", model.needs, availability.needs),
    run: { ...model.run, summary: unread ? `${OFFLINE.unread} · 다시 연결되면 새로 읽어요` : `${OFFLINE.summary} · ${model.run.summary}` } };
}

function buildOnlineViewModel(input: LiveModelInput): ViewModel {
  const { overview: o, connection: c, now, state: s } = input;
  const phase = livePhase({ overview: o, connection: c });
  const courseDates = phase === "verified" && o?.status === "ready" ? input.courseDates : undefined;
  const view = typeof c === "object" && c !== null ? c : null;
  const collection = phase === "verified" ? view!.collection : null;

  // clock, week and plan days from the browser clock in KST (the term week is known only server-side)
  const t = kst(now), time = `${pad(t.hh)}:${pad(t.mi)}`;
  const at = (k: number) => kst(new Date(now.getTime() + (k - t.day) * DAY_MS));
  const week = Array.from({ length: 7 }, (_, i) => at(i)), plan = Array.from({ length: 12 }, (_, i) => at(i));

  const courses = courseViews(o, collection, t.day, t.hh * 60 + t.mi, phase === "verified" ? inboxCourses(input.inbox) : null);
  // DP04.29: a course the current timetable no longer lists (dropped at add/drop, or a previous term's) is never shown
  // as current: its stored drafts and applied events stay where they are, they just do not count here.
  const current = o?.status === "ready" ? new Set(o.courses.map(c => c.id)) : null;
  const ofCurrent = <T extends { courseKey: string }>(rows: readonly T[]): T[] => rows.filter(r => !current || current.has(r.courseKey));
  const scope = current ? [...current].sort().join("\n") : "";
  const total = courses.length, stored = roundOf(collection);
  const counts = Object.fromEntries(["collected", "awaiting-auth", "verifying", "collecting", "failed", "queued", "awaiting-budget"].map(k => [k, 0])) as Record<CourseStatus, number>;
  for (const course of courses) counts[course.status]++;
  const needs = needsFor(phase, o, c);
  const session = sessionFor(phase, o, c);
  const coursesAv = coursesAvailability(o, phase);
  const loading = phase === "checking" || (o === null && phase !== "signed-out");
  const word = phase === "verified" ? null : VERDICT[phase];
  // The stored round measures this timetable only through the courses it covers (courseViews matched them by courseKey):
  // over none of them — last term's round after a rollover, any round before a timetable is stored — it is no measure
  // here, and its words say only what it says about the account (roundWords).
  const covered = counts.collected + counts["awaiting-auth"] + counts.failed, round = covered ? stored : null;
  const words: RunWords = collection?.fault === "reauth_required"
    ? { verdict: "로그인 확인 필요", label: `로그인 확인 필요${stored ? " · 이전 결과" : ""}`, phase: "stopped", headline: "수집하려면 학교 로그인 확인이 필요해요" }
    : stored ? roundWords(stored, counts.collected, covered, total, o) : collection
    ? { ...RUN_WORD[collection.status], phase: collection.status === "blocked" ? "failed" : "stopped", headline: null }
    : { verdict: word ?? "모름", label: word ?? "모름", phase: "stopped", headline: null };
  // A measured round says how many timetable courses it collected (a course outside the round was not collected by
  // it); without one the count is 모름, never a measured 0/n.
  const ratio = !total ? "—" : !round ? "모름" : `${round.retained ? "이전 " : ""}${counts.collected}/${total}`;

  const inbox = input.inbox !== undefined && phase === "verified"
    ? projectStudentInbox(input.inbox, input.inboxEpoch ?? 0, stored?.retained, now) : null;
  const timing = roundTiming(round?.result);
  const unknown = courses.filter(course => course.newCount === null);
  const stale = !round || round.retained || unknown.length > 0;
  const run: RunView = {
    id: "", label: words.label, window: timing?.window ?? "—", duration: timing?.duration ?? "—", cost: "$—", budget: "—",
    task: "시간표는 학생 계정에서 읽어요 · 공지·과제는 저장된 수집 결과에서, 날짜 후보는 그 본문에서 읽어요",
    phase: words.phase, verdict: words.verdict,
    // Without a stored round `collected` is 0 only because the field is a number — options draw `ratio` (모름).
    counts, collected: counts.collected, total, ratio, round: round ? { retained: round.retained } : null,
    stale, staleAt: stale && timing ? timing.end : null, unknown,
    summary: summaryFor(phase, o, total, words.headline, coursesAv, inbox?.availability ?? null),
    handoff: { phase: "none", scope: "course", courseIds: [], since: "", wait: "", expires: "", consequence: "", trail: "", steps: [] },
    session: { state: session.state, word: SESSION_WORD[session.state], reason: session.reason },
  };

  // U29.2: a meeting with clock times (from a published period table) sits in its time slot; one without keeps its
  // weekday and period wording as an all-day chip.
  const cite = periodCitation(o), blocks = classBlocks(courses, heldTable(o));
  // U52: 휴강 from notice bodies (live/class-cancellations): a judged mark, or a 확인 전 candidate the student confirmed,
  // cancels that course's occurrence on its date this week. The class stays on the timetable, drawn as cancelled, and
  // opens a source that quotes the body's class-cancellation span (본문 확인 opens the whole notice). U52.1: the notices
  // are every stored one the course-dates read returns with that span, not only the latest round's inbox.
  const iso = (k: ReturnType<typeof kst>) => `${k.y}-${pad(k.m)}-${pad(k.d)}`, weekISO = week.map(iso);
  const judged = courseDates?.state === "ready" ? judgeCancellations(courseDates.cancellations ?? [], courseDates.rows,
    new Map(courses.map(x => [x.id, x.meetings]))) : { marks: [], candidates: [] };
  const sources = { ...(inbox?.sources ?? {}) }, cancelled = new Map<string, { sourceId: string; by: "notice" | "me" }>();
  const cancelSource = ({ id, notice }: { id: string; notice: CourseCancellation }) => {
    const text = notice.evidence.text;
    sources[id] = { id, kind: "notice", courseId: notice.courseKey, title: notice.title, label: "공지 · 저장된 원문", chip: "휴강 근거",
      body: text, highlight: { start: 0, end: text.length }, timecode: null, note: "본문에서 휴강을 말한 부분이에요.",
      readRef: { courseKey: notice.courseKey, artifactId: notice.artifactId, revisionId: notice.revisionId, epoch: input.inboxEpoch ?? 0 } };
    return id;
  };
  const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}(${WEEK[weekdayIndex(date)]})`;
  for (const m of judged.marks) {
    cancelled.set(`${m.courseId}|${m.date}`, { sourceId: cancelSource(m), by: "notice" });
  }
  const candidates: CandidateView[] = judged.candidates.map(c => {
    const name = courses.find(x => x.id === c.courseId)?.name ?? "", src = cancelSource(c);
    const options = c.dates.map(d => ({ label: md(d.date), day: weekISO.indexOf(d.date) >= 0 ? weekISO.indexOf(d.date) : null }));
    const confirmed = s.candidates[c.id] ?? null, picked = confirmed && c.dates[options.findIndex(o => o.label === confirmed.label)];
    if (picked) cancelled.set(`${c.courseId}|${picked.date}`, { sourceId: src, by: "me" });
    return { id: c.id, courseId: c.courseId, kind: "휴강", title: `${name} · 휴강 확인 전`, why: `${c.reason} · “${c.evidence.text}”`,
      sourceId: src, options, confirmed, nodate: options.length === 0 };
  });
  const cancelOf = (courseId: string, day: number) => cancelled.get(`${courseId}|${weekISO[day]}`);
  const classes: ClassView[] = blocks.filter(b => b.day === t.day).map(b => ({ courseId: b.courseId, title: b.title,
    start: hours(b.start), end: hours(b.end), state: cancelOf(b.courseId, b.day) ? "cancelled" : "normal", sourceId: cancelOf(b.courseId, b.day)?.sourceId ?? null,
    note: [`${b.start}–${b.end}`, b.rooms.join(", ") || "강의실 모름", b.periods.join(" + "), cite].filter(Boolean).join(" · ") }));
  const events: WeekEventView[] = blocks.map(b => ({ id: `class-${b.courseId}-${b.day}-${b.start}`, day: b.day, courseId: b.courseId,
    title: b.title, start: hours(b.start), end: hours(b.end), kind: "class", cancelled: !!cancelOf(b.courseId, b.day),
    sourceId: cancelOf(b.courseId, b.day)?.sourceId ?? null, state: cancelOf(b.courseId, b.day) ? "cancelled" : "class" }));
  const untimed = courses.reduce((n, c) => n + c.meetings.filter(m => !m.start).length, 0);
  const allDay: AllDayFixture[] = courses
    .flatMap((course, ci) => course.meetings.map((m, mi) => ({ ci, mi, course, m })))
    .filter(x => !x.m.start)
    .sort((a, b) => a.m.day - b.m.day || a.ci - b.ci || a.mi - b.mi)
    .map(({ course, m, mi }) => {
      const x = cancelOf(course.id, m.day);
      return { id: `class-${course.id}-${mi}`, day: m.day, text: `${x ? "휴강 · " : ""}${course.name} ${m.period}`, courseId: course.id,
        kind: "class", note: x ? (x.by === "me" ? "휴강 · 내가 확정 · 공지 본문 근거" : "휴강 · 공지 본문 기준") : "시간표 · 요일과 교시만 알아요",
        sourceId: x?.sourceId ?? null };
    });

  const board: BoardView = {
    id: s.board.id, title: s.board.title, subtitle: s.board.subtitle,
    frames: s.board.frames.map(fr => ({ ...fr, pending: null })),
    items: s.board.items.map(it => ({ ...it, pending: null, movedFrom: null })),
    arrows: s.board.arrows.map(a => ({ ...a, pending: null })),
    tray: inbox?.items.map(item => ({ item, placed: false, sentFromToday: false })) ?? [],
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

  const studyPage = phase === "verified" && input.studyDrafts ? scoped(input.studyDrafts, scope, d => ({ ...d, drafts: ofCurrent(d.drafts) })) : undefined;
  const latest = studyPage?.drafts.find(row => row.state === "draft" && !row.violations.length && !row.publication)
    ?? studyPage?.drafts.find(row => row.publication);
  if (latest) {
    study.noteId = latest.draft.artifactId;
    study.draftHash = latest.draft.revisionId;
    study.drafted = latest.observedAt;
    study.state = latest.publication ? "confirmed" : "draft";
    study.confirmed = !!latest.publication;
    study.label = latest.publication ? "확정됨" : "확인 대기";
    if (!latest.publication) needs.push({ id: "need-study-draft", key: "draft", chip: "복습 노트", title: latest.title,
      meta: latest.weekKey, why: "확인할 복습 노트 초안이 있어요.", consequence: "확인한 리비전만 게시돼요.",
      primary: "초안 보기", target: { kind: "view", view: "notes", sub: "study" },
      courseIds: [latest.courseKey], rank: needs.length + 1, wait: null });
  }

  const turns = [...s.turns].reverse();
  const dailyUsage = usageView(o?.status === "sign_in_required" ? { status: "signed-out" } : input.usage);
  const progressRead = phase === "verified" ? input.proposalProgress : undefined;
  const progress = progressRead === "unavailable" ? undefined : progressRead;
  const availability: Record<Area, Availability> = {
    inbox: inbox?.availability ?? ((input.inbox !== undefined ? untilVerified(phase, "저장된 공지·과제를", "새 항목은 0이 아니라 모름") : null)
      ?? A("unavailable", MISSING.inbox)),
    // Verified with the overview unread: whether the timetable still has to be collected is not known yet.
    needs: phase === "checking" || (phase === "verified" && o === null && !needs.length) ? A("loading", "학생 계정 상태를 확인하고 있어요")
      : needs.length ? A("ok")
      // without a readable study-drafts page the queue is not complete: no account action, never '할 일은 없어요' then
      : A("empty", phase === "verified" && !studyPage ? MISSING.needsNoDrafts : MISSING.needsEmpty),
    run: phase === "checking" ? A("loading", "수집 상태를 확인하고 있어요")
      : phase === "server-unavailable" ? A("unavailable", "수집 상태를 확인하지 못했어요")
      : phase === "signed-out" ? A("unavailable", "학생 계정을 연결하기 전이에요") : A("ok", runReason(o, stored, round !== null)),
    courses: coursesAv,
    classes: coursesAv.state !== "ok" ? coursesAv : !blocks.length ? A("unavailable", MISSING.classes)
      : A("ok", `수업 시각은 ${cite}${untimed ? ` · 시각을 모르는 수업 ${untimed}개는 요일과 교시만 알아요` : ""}`),
    deadlines: courseDates?.state === "ready" ? (courseDates.rows.length ? A("ok", "날짜 후보 · 확인 전")
      : courseDates.unreadCourses ? A("unavailable", "일부 과목의 본문을 읽지 못했어요") : A("empty", "본문에서 찾은 날짜 후보가 없어요"))
      : courseDates?.state === "loading" ? A("loading", "공지와 과제에서 날짜를 읽고 있어요")
      : courseDates ? A("unavailable", "날짜 후보를 읽지 못했어요")
      : untilVerified(phase, "공지·과제 본문의 날짜 후보를") ?? A("unavailable", MISSING.deadlines),
    calendar: coursesAv.state !== "ok" ? coursesAv : A("ok", (judged.marks.length ? `휴강 ${judged.marks.length}건 · 공지 본문 기준 · ` : "") + (blocks.length
      ? [`수업 시각은 ${cite}`, courseDates?.state === "ready" ? "본문의 날짜 후보예요" : courseDates?.state === "loading" ? "날짜 후보를 읽고 있어요"
        : courseDates?.state === "unavailable" ? "날짜 후보를 읽지 못했어요" : ""].filter(Boolean).join(" · ")
      : courseDates?.state === "ready" ? "시간표의 요일·교시와 본문의 날짜 후보예요"
      : courseDates?.state === "loading" ? "요일과 교시만 보여요 · 날짜 후보를 읽고 있어요"
      : courseDates?.state === "unavailable" ? "요일과 교시만 보여요 · 날짜 후보를 읽지 못했어요" : MISSING.calendar)),
    board: hasBoard ? A("ok") : A("empty", MISSING.board),
    notes: firstPage ? A("ok") : A("unavailable", MISSING.notes),
    study: studyPage ? (studyPage.drafts.length || studyPage.cursor ? A("ok") : A("empty", "아직 복습 노트 초안이 없어요."))
      : A("unavailable", MISSING.study),
    usage: dailyUsage.availability,
    agent: progress?.generationReady ? A("ok", progress.count
      ? `최근 제안 ${progress.count}건 · ${progress.total}단계 중 ${progress.completed}단계 처리` : "저장한 원문으로 제안을 요청할 수 있어요.")
      : progress ? A("unavailable", "에이전트 제안 생성은 아직 준비 전이에요")
      : progressRead === "unavailable" ? A("unavailable", "에이전트 제안 기록을 읽지 못했어요 · 다시 확인하면 새로 읽어요")
      : untilVerified(phase, "에이전트 제안 기록을") ?? A("unavailable", "에이전트 제안 기록을 지금 확인할 수 없어요"),
  };
  const mascot = mascotFor(phase, o, c, words.phase, counts.collected);
  if (phase === "verified" && o?.status === "ready" && o.updatedAt) {
    const reference = timetableReference(o.updatedAt);
    for (const area of ["courses", "classes", "calendar"] as const) {
      const { state, reason } = availability[area];
      availability[area] = A(state, reason ? `${reason} · ${reference}` : reference);
    }
  }

  return {
    source: "live",
    appliedCalendar: phase === "verified" && o?.status === "ready" && input.appliedCalendar
      ? scoped(input.appliedCalendar, scope, cal => ({ ...cal, events: ofCurrent(cal.events),
        ...(cal.lectureComparisons && { lectureComparisons: { ...cal.lectureComparisons, items: ofCurrent(cal.lectureComparisons.items) } }) }))
      : undefined,
    courseDates,
    ...(o?.status === "ready" && o.term ? { term: o.term } : {}),
    ...(cite && blocks.length ? { periodCitation: cite } : {}),
    availability,
    review: "live",
    demoLabel: phase === "signed-out" ? "실제 데이터 · 계정 연결 전" : phase === "checking" ? "실제 데이터 · 확인 중" : "실제 데이터 · 내 학생 계정",
    loading,
    clock: { iso: `${t.y}-${pad(t.m)}-${pad(t.d)}T${time}:00+09:00`, dateLabel: `${t.m}월 ${t.d}일 ${WEEK[t.day]}`, weekLabel: "이번 주", time,
      stamp: `${t.m}/${t.d}(${WEEK[t.day]}) ${time} KST`, dayIndex: t.day },
    run, courses, needs, needsCount: needsCount("live", needs, availability.needs), inbox: inbox?.items ?? [], inboxTotal: inbox?.items.length ?? 0,
    ...(inbox ? { inboxRead: inbox.read } : {}), classes, deadlines: [], todos: [],
    plan: { days: plan.map(d => String(d.d)), dows: plan.map(d => WEEK[d.day]!), todayIndex: t.day,
      range: `${plan[0]!.m}/${plan[0]!.d} – ${plan[11]!.m}/${plan[11]!.d}`, rows: [], agentCount: progress?.count ?? 0,
      agentRead: progress ? "read" : progressRead === "unavailable" ? "failed" : "unread" },
    week: { label: `${week[0]!.m}월 ${week[0]!.d}일 – ${week[6]!.m}월 ${week[6]!.d}일`,
      days: week.map((d, i) => ({ dow: WEEK[i]!, date: d.d, today: i === t.day })), events, allDay },
    candidates, fleet: { subWorkers: [] }, tools: [],
    activity: turns.map(x => ({ time: x.time, text: x.label, turn: x.turn, undone: x.undone })),
    usage: dailyUsage.usage,
    segments: [], board,
    notes: { tree, pages, defaultId: firstPage },
    study,
    proposals: s.proposals.map(p => ({ ...p, pending: p.steps.filter(x => x.status === "pending").length, accepted: p.steps.filter(x => x.status === "accepted").length })),
    undo: turns.find(x => !x.undone) ?? null,
    sources,
    materials: materialViews(s, input.analyses),
    readback: null,
    prefs: s.prefs,
    passed: s.passed,
    mascot: { ...mascot, src: input.art?.[mascot.pose] ?? "" },
  };
}
